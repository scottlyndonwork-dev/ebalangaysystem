/**
 * Direct (manual) assignment of a delivery, skipping offers, and reassignment before pickup.
 * Works on the whole delivery, so every order of a batch moves together.
 */
import { Rooms, SocketEvent } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { loadOrder, orderRooms, writeOutbox } from '../orders/service.js';
import { transitionOrder } from '../orders/transitions.js';
import { lockDelivery, lockOrders, logAttempt } from './engine.js';
import { DELIVERY_DONE, DELIVERY_SEARCHING, releaseRiderIfIdle, withdrawOffers } from './legs.js';

/** Before pickup the job can still move to another rider. */
const REASSIGNABLE = ['assigned', 'at_merchant'];

export interface AssignDeliveryArgs {
  deliveryId: string;
  riderId: string;
  actor: 'system' | 'admin';
  actorUserId: string | null;
  reason: string | null;
  now: Date;
  /** Optimistic check per order id (the direct-assign wrapper passes the caller's version). */
  expectedVersions?: Readonly<Record<string, number>>;
  /** Refuse riders who are offline (admin picks; tests assign directly). */
  requireOnline?: boolean;
}

export interface AssignDeliveryResult {
  mode: 'assigned' | 'reassigned';
  orderIds: string[];
  previousRiderId: string | null;
}

const openOrderIds = async (tx: Tx, deliveryId: string) => {
  const legs = await tx.deliveryLeg.findMany({
    where: { deliveryId, status: { not: 'skipped' } },
    orderBy: { sequence: 'asc' },
    select: { orderId: true },
  });
  return [...new Set(legs.map((l) => l.orderId))];
};

/**
 * Searching delivery → assigned to `riderId` (offers withdrawn, each order → rider_assigned).
 * Assigned / at-merchant delivery with another rider → reassigned: no order status changes,
 * orders.rider_id swaps with a version bump, the old rider is told the job is gone.
 * Locks: orders → delivery → rider (the same order as accept).
 */
export async function assignDelivery(tx: Tx, a: AssignDeliveryArgs): Promise<AssignDeliveryResult> {
  const { deliveryId, riderId, now } = a;
  const orderIds = await openOrderIds(tx, deliveryId);
  await lockOrders(tx, orderIds);
  await lockDelivery(tx, deliveryId);
  // A batch may have added an order between the read and the lock.
  const locked = await openOrderIds(tx, deliveryId);
  if (locked.length !== orderIds.length || locked.some((id) => !orderIds.includes(id))) {
    throw new AppError('CONFLICT', 'The job changed, try again');
  }
  if (!orderIds.length) throw new AppError('CONFLICT', 'The job has no open orders');
  await tx.$queryRaw`SELECT id FROM riders WHERE id = ${riderId}::uuid FOR UPDATE`;

  const rider = await tx.rider.findUnique({
    where: { id: riderId },
    select: { verificationStatus: true, status: true },
  });
  if (rider?.verificationStatus !== 'approved') {
    throw new AppError('VALIDATION_FAILED', 'Rider is not approved');
  }
  if (a.requireOnline && rider.status === 'offline') {
    throw new AppError('VALIDATION_FAILED', 'Rider is offline');
  }
  const d = await tx.delivery.findUniqueOrThrow({
    where: { id: deliveryId },
    select: { status: true, riderId: true, searchRadiusM: true },
  });
  if (DELIVERY_DONE.includes(d.status)) throw new AppError('CONFLICT', 'The job is finished');
  if (d.riderId === riderId) throw new AppError('CONFLICT', 'The rider already has this job');
  const first = orderIds[0] as string;
  const attempt = {
    deliveryId,
    orderId: first,
    riderId,
    round: 1,
    radiusM: d.searchRadiusM ?? 0,
    reason: a.reason ?? a.actor,
    startedAt: now,
    endedAt: now,
  };

  if (!d.riderId) {
    if (!DELIVERY_SEARCHING.includes(d.status)) {
      throw new AppError('CONFLICT', 'The job is not waiting for a rider');
    }
    await withdrawOffers(tx, deliveryId, first, 'manual_assign', now);
    await tx.delivery.update({
      where: { id: deliveryId },
      data: { riderId, status: 'assigned', assignedAt: now, version: { increment: 1 } },
    });
    for (const orderId of orderIds) {
      await transitionOrder(tx, {
        orderId,
        to: 'rider_assigned',
        actor: a.actor,
        actorUserId: a.actorUserId,
        expectedVersion: a.expectedVersions?.[orderId],
        reason: a.reason,
        data: { riderId },
        now,
      });
    }
    await logAttempt(tx, { ...attempt, outcome: 'manual_assign', metadata: { orderIds } });
    await markOnDelivery(tx, riderId);
    return { mode: 'assigned', orderIds, previousRiderId: null };
  }

  if (!REASSIGNABLE.includes(d.status)) {
    throw new AppError('CONFLICT', 'The job can only be reassigned before pickup');
  }
  const previousRiderId = d.riderId;
  const updated = await tx.delivery.update({
    where: { id: deliveryId },
    data: { riderId, assignedAt: now, version: { increment: 1 } },
    select: { version: true },
  });
  for (const orderId of orderIds) {
    await tx.order.update({
      where: { id: orderId },
      data: { riderId, version: { increment: 1 } },
    });
    const o = await loadOrder(tx, { id: orderId });
    await writeOutbox(tx, {
      event: SocketEvent.ORDER_UPDATED,
      orderId,
      version: o.version,
      data: {
        status: o.status,
        previousStatus: o.status,
        actor: a.actor,
        etaAt: o.etaAt?.toISOString() ?? null,
      },
      rooms: orderRooms(o),
    });
  }
  await writeEvent(tx, {
    event: SocketEvent.RIDER_JOB_CANCELLED,
    aggregateType: 'delivery',
    aggregateId: deliveryId,
    version: updated.version,
    data: { deliveryId, orderId: first, reason: 'reassigned' },
    rooms: [Rooms.rider(previousRiderId)],
    occurredAt: now,
  });
  await logAttempt(tx, {
    ...attempt,
    outcome: 'reassigned',
    metadata: { orderIds, fromRiderId: previousRiderId },
  });
  await markOnDelivery(tx, riderId);
  await releaseRiderIfIdle(tx, previousRiderId);
  return { mode: 'reassigned', orderIds, previousRiderId };
}

async function markOnDelivery(tx: Tx, riderId: string): Promise<void> {
  await tx.rider.updateMany({
    where: { id: riderId, status: { not: 'on_delivery' } },
    data: { status: 'on_delivery', version: { increment: 1 } },
  });
}
