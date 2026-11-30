import type { Tx } from '../../db.js';
import { assignDelivery } from '../dispatch/assign.js';
import { DELIVERY_DONE } from '../dispatch/legs.js';
import { AppError } from '../../lib/errors.js';
import { haversineM } from '../../lib/geo.js';
import { loadOrder, type OrderRow } from './service.js';

/**
 * Direct assignment of one order (status -> rider_assigned), skipping offers: takes over the
 * order's searching delivery if dispatch already opened one (every order on it moves), else opens
 * a single-order delivery. Used by tests and system paths; admins assign by delivery.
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
  const live = await tx.delivery.findFirst({
    where: { legs: { some: { orderId: args.orderId } }, status: { notIn: [...DELIVERY_DONE] } },
    select: { id: true, riderId: true },
  });
  if (live?.riderId) throw new AppError('CONFLICT', 'The order already has a rider job');

  let deliveryId = live?.id;
  if (!deliveryId) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: args.orderId },
      select: {
        dropoffLat: true,
        dropoffLng: true,
        riderEarningCentavos: true,
        merchant: { select: { lat: true, lng: true, zoneId: true } },
      },
    });
    if (order.dropoffLat === null || order.dropoffLng === null) {
      throw new AppError('VALIDATION_FAILED', 'Order has no drop-off location');
    }
    const store = { lat: order.merchant.lat, lng: order.merchant.lng };
    const dropoff = { lat: order.dropoffLat, lng: order.dropoffLng };
    const d = await tx.delivery.create({
      data: {
        zoneId: order.merchant.zoneId,
        status: 'searching',
        distanceMeters: Math.round(haversineM(store, dropoff)),
        riderFeeCentavos: order.riderEarningCentavos,
        createdAt: now,
        legs: {
          create: [
            { orderId: args.orderId, sequence: 1, kind: 'pickup', ...store },
            { orderId: args.orderId, sequence: 2, kind: 'dropoff', ...dropoff },
          ],
        },
      },
      select: { id: true },
    });
    deliveryId = d.id;
  }

  await assignDelivery(tx, {
    deliveryId,
    riderId: args.riderId,
    actor: args.actor,
    actorUserId: args.actorUserId ?? null,
    reason: args.reason ?? null,
    now,
    ...(args.expectedVersion !== undefined
      ? { expectedVersions: { [args.orderId]: args.expectedVersion } }
      : {}),
  });
  return loadOrder(tx, { id: args.orderId });
}
