import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { haversineM } from '../../lib/geo.js';
import { DELIVERY_DONE, DELIVERY_SEARCHING, withdrawOffers } from '../dispatch/legs.js';
import type { OrderRow } from './service.js';
import { transitionOrder } from './transitions.js';

/**
 * Direct assignment (status -> rider_assigned), skipping offers: takes over the order's searching
 * delivery if dispatch already opened one (its offers are withdrawn), else opens a single-order
 * delivery. Used by admins and tests; riders normally get jobs through offers.
 */
export async function assignRider(
  tx: Tx,
  args: {
    orderId: string;
    riderId: string;
    actor: 'system' | 'admin';
    actorUserId?: string | null;
    expectedVersion?: number;
    reason?: string | null;
  },
): Promise<OrderRow> {
  const now = new Date();
  const rider = await tx.rider.findUnique({
    where: { id: args.riderId },
    select: { verificationStatus: true },
  });
  if (rider?.verificationStatus !== 'approved') {
    throw new AppError('VALIDATION_FAILED', 'Rider is not approved');
  }
  const order = await transitionOrder(tx, {
    orderId: args.orderId,
    to: 'rider_assigned',
    actor: args.actor,
    actorUserId: args.actorUserId ?? null,
    expectedVersion: args.expectedVersion,
    reason: args.reason ?? null,
    data: { riderId: args.riderId },
    now,
  });
  if (order.dropoffLat === null || order.dropoffLng === null) {
    throw new AppError('VALIDATION_FAILED', 'Order has no drop-off location');
  }

  const live = await tx.delivery.findFirst({
    where: { legs: { some: { orderId: order.id } }, status: { notIn: [...DELIVERY_DONE] } },
    select: { id: true, status: true, riderId: true, searchRadiusM: true },
  });
  let deliveryId: string;
  if (live && !live.riderId && DELIVERY_SEARCHING.includes(live.status)) {
    await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${live.id}::uuid FOR UPDATE`;
    await withdrawOffers(tx, live.id, order.id, 'manual_assign', now);
    await tx.delivery.update({
      where: { id: live.id },
      data: {
        riderId: args.riderId,
        status: 'assigned',
        assignedAt: now,
        version: { increment: 1 },
      },
    });
    deliveryId = live.id;
  } else if (live) {
    throw new AppError('CONFLICT', 'The order already has a rider job');
  } else {
    const store = await tx.merchant.findUniqueOrThrow({
      where: { id: order.merchantId },
      select: { lat: true, lng: true, zoneId: true },
    });
    const dropoff = { lat: order.dropoffLat, lng: order.dropoffLng };
    const d = await tx.delivery.create({
      data: {
        riderId: args.riderId,
        zoneId: store.zoneId,
        status: 'assigned',
        assignedAt: now,
        distanceMeters: Math.round(haversineM(store, dropoff)),
        riderFeeCentavos: order.riderEarningCentavos,
        legs: {
          create: [
            { orderId: order.id, sequence: 1, kind: 'pickup', lat: store.lat, lng: store.lng },
            { orderId: order.id, sequence: 2, kind: 'dropoff', ...dropoff },
          ],
        },
      },
      select: { id: true },
    });
    deliveryId = d.id;
  }
  await tx.dispatchAttempt.create({
    data: {
      deliveryId,
      orderId: order.id,
      riderId: args.riderId,
      radiusM: live?.searchRadiusM ?? 0,
      outcome: 'manual_assign',
      reason: args.reason ?? args.actor,
      startedAt: now,
      endedAt: now,
    },
  });
  await tx.rider.updateMany({
    where: { id: args.riderId, status: { not: 'on_delivery' } },
    data: { status: 'on_delivery', version: { increment: 1 } },
  });
  return order;
}
