import { type OrderStatus, Rooms, SocketEvent } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import type { DeliveryStatus } from '../../generated/prisma/client.js';
import { writeEvent } from '../../lib/outbox.js';

export const DELIVERY_DONE: readonly DeliveryStatus[] = ['delivered', 'cancelled', 'failed'];
/** A rider is working these. */
export const DELIVERY_ACTIVE: readonly DeliveryStatus[] = ['assigned', 'at_merchant', 'picked_up'];
/** Dispatch is still looking for a rider. */
export const DELIVERY_SEARCHING: readonly DeliveryStatus[] = ['searching', 'offered'];

const LEG_DONE = ['completed', 'skipped'];

interface LegLike {
  kind: string;
  status: string;
}

/** Delivery status implied by its legs (and whether a rider holds it). */
export function deliveryStatusFromLegs(
  legs: readonly LegLike[],
  current: DeliveryStatus,
  hasRider: boolean,
  anyFailed: boolean,
): DeliveryStatus {
  if (legs.length && legs.every((l) => LEG_DONE.includes(l.status))) {
    if (legs.some((l) => l.kind === 'dropoff' && l.status === 'completed')) return 'delivered';
    return anyFailed ? 'failed' : 'cancelled';
  }
  if (!hasRider) return current;
  const pickups = legs.filter((l) => l.kind === 'pickup');
  if (pickups.some((l) => l.status === 'completed')) return 'picked_up';
  if (pickups.some((l) => l.status === 'arrived')) return 'at_merchant';
  return 'assigned';
}

/**
 * Moves this order's legs with its new status, then recomputes each affected delivery from all
 * of its legs (a batched delivery stays live while another order is still on it).
 */
export async function syncDeliveryLegs(
  tx: Tx,
  args: { orderId: string; status: OrderStatus; now: Date; reason?: string | null },
): Promise<void> {
  const { orderId, status, now } = args;
  const legs = await tx.deliveryLeg.findMany({
    where: { orderId, delivery: { status: { notIn: [...DELIVERY_DONE] } } },
    select: { id: true, kind: true, status: true, deliveryId: true },
  });
  if (!legs.length) return;

  const set = (kind: string, from: string[], data: Record<string, unknown>) =>
    tx.deliveryLeg.updateMany({ where: { orderId, kind, status: { in: from } }, data });
  switch (status) {
    case 'rider_at_merchant':
      await set('pickup', ['pending'], { status: 'arrived', arrivedAt: now });
      break;
    case 'picked_up':
      await set('pickup', ['pending', 'arrived'], { status: 'completed', completedAt: now });
      break;
    case 'delivered':
      await set('dropoff', ['pending', 'arrived'], { status: 'completed', completedAt: now });
      break;
    case 'cancelled':
    case 'failed':
      await tx.deliveryLeg.updateMany({
        where: { orderId, status: { in: ['pending', 'arrived'] } },
        data: { status: 'skipped', completedAt: now },
      });
      break;
    default:
      return;
  }

  for (const deliveryId of new Set(legs.map((l) => l.deliveryId))) {
    // Lock order everywhere: order → delivery → offer (accept/expire take the same path).
    await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${deliveryId}::uuid FOR UPDATE`;
    const d = await tx.delivery.findUniqueOrThrow({
      where: { id: deliveryId },
      select: {
        status: true,
        riderId: true,
        version: true,
        legs: { select: { kind: true, status: true, order: { select: { status: true } } } },
      },
    });
    const anyFailed = d.legs.some((l) => l.order.status === 'failed');
    const next = deliveryStatusFromLegs(d.legs, d.status, d.riderId !== null, anyFailed);
    const done = DELIVERY_DONE.includes(next);
    let version = d.version;
    if (next !== d.status) {
      const updated = await tx.delivery.update({
        where: { id: deliveryId },
        data: { status: next, version: { increment: 1 }, ...(done ? { completedAt: now } : {}) },
        select: { version: true },
      });
      version = updated.version;
    }
    const closed = status === 'cancelled' || status === 'failed';
    // Searching: the outstanding offer no longer matches the job (or there is no job left).
    if (closed && !d.riderId) await withdrawOffers(tx, deliveryId, orderId, 'order_closed', now);
    // Cancelled under the rider (store/admin): the order drops off their job.
    if (status === 'cancelled' && d.riderId) {
      await writeEvent(tx, {
        event: SocketEvent.RIDER_JOB_CANCELLED,
        aggregateType: 'delivery',
        aggregateId: deliveryId,
        version,
        data: { deliveryId, orderId, reason: args.reason ?? status },
        rooms: [Rooms.rider(d.riderId)],
        occurredAt: now,
      });
    }
    if (done && d.riderId) await releaseRiderIfIdle(tx, d.riderId);
  }
}

/** Supersedes the delivery's open offers and tells those riders. */
export async function withdrawOffers(
  tx: Tx,
  deliveryId: string,
  orderId: string,
  reason: string,
  now: Date,
): Promise<number> {
  const open = await tx.deliveryOffer.findMany({
    where: { deliveryId, status: 'offered' },
    select: { id: true, riderId: true },
  });
  let withdrawn = 0;
  for (const o of open) {
    const { count } = await tx.deliveryOffer.updateMany({
      where: { id: o.id, status: 'offered' },
      data: { status: 'superseded', respondedAt: now },
    });
    if (!count) continue;
    withdrawn++;
    await tx.dispatchAttempt.updateMany({
      where: { offerId: o.id, outcome: 'offered' },
      data: { outcome: 'superseded', reason, endedAt: now },
    });
    await writeEvent(tx, {
      event: SocketEvent.RIDER_JOB_CANCELLED,
      aggregateType: 'delivery_offer',
      aggregateId: o.id,
      version: 2,
      data: { deliveryId, orderId, reason },
      rooms: [Rooms.rider(o.riderId)],
      occurredAt: now,
    });
  }
  if (withdrawn) {
    await tx.delivery.updateMany({
      where: { id: deliveryId, status: 'offered', riderId: null },
      data: { status: 'searching', version: { increment: 1 } },
    });
  }
  return withdrawn;
}

/** Back to `online` once the rider holds no active delivery. */
export async function releaseRiderIfIdle(tx: Tx, riderId: string): Promise<void> {
  const active = await tx.delivery.count({
    where: { riderId, status: { in: [...DELIVERY_ACTIVE] } },
  });
  if (active === 0) {
    await tx.rider.updateMany({
      where: { id: riderId, status: 'on_delivery' },
      data: { status: 'online', version: { increment: 1 } },
    });
  }
}
