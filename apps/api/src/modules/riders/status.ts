import type { RiderStatusResult, SetRiderStatusInput } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import type { RedisClient } from '../../redis.js';
import { closeOfferAttempt, lockDelivery, offerNext, reopenSearch } from '../dispatch/engine.js';
import { DELIVERY_ACTIVE } from '../dispatch/legs.js';
import { riderOf } from '../dispatch/offers.js';
import { loadDispatchSettings } from '../dispatch/settings.js';

const lockRider = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM riders WHERE id = ${id}::uuid FOR UPDATE`;

async function result(tx: Tx, riderId: string): Promise<RiderStatusResult> {
  const r = await tx.rider.findUniqueOrThrow({ where: { id: riderId }, select: { status: true } });
  const shift = await tx.riderShift.findFirst({
    where: { riderId, endedAt: null },
    orderBy: { startedAt: 'desc' },
    select: { id: true, startedAt: true },
  });
  return {
    status: r.status,
    shiftId: shift?.id ?? null,
    shiftStartedAt: shift?.startedAt.toISOString() ?? null,
  };
}

/**
 * Rider goes online (approved only; opens a shift in their primary zone) or offline (refused
 * while holding a delivery; an open offer is declined and passed on; the shift ends).
 * Repeating the current status is a no-op.
 */
export async function setRiderStatus(
  deps: { db: Db; redis: RedisClient },
  userId: string,
  input: SetRiderStatusInput,
  now = new Date(),
): Promise<RiderStatusResult> {
  const { db, redis } = deps;
  const rider = await riderOf(db, userId);

  if (input.status === 'online') {
    return db.$transaction(async (tx) => {
      await lockRider(tx, rider.id);
      await tx.rider.updateMany({
        where: { id: rider.id, status: 'offline' },
        data: { status: 'online', version: { increment: 1 } },
      });
      const open = await tx.riderShift.count({ where: { riderId: rider.id, endedAt: null } });
      if (!open) {
        const zone = await tx.riderZone.findFirst({
          where: { riderId: rider.id },
          orderBy: { isPrimary: 'desc' },
          select: { zoneId: true },
        });
        await tx.riderShift.create({
          data: { riderId: rider.id, zoneId: zone?.zoneId ?? null, startedAt: now },
        });
      }
      return result(tx, rider.id);
    });
  }

  const s = await loadDispatchSettings(db);
  // An offer made after this read just expires (offline riders are not candidates after commit).
  const offer = await db.deliveryOffer.findFirst({
    where: { riderId: rider.id, status: 'offered' },
    select: { id: true, deliveryId: true },
  });
  return db.$transaction(async (tx) => {
    // Lock order as accept: delivery → rider.
    if (offer) await lockDelivery(tx, offer.deliveryId);
    await lockRider(tx, rider.id);
    const active = await tx.delivery.count({
      where: { riderId: rider.id, status: { in: [...DELIVERY_ACTIVE] } },
    });
    if (active) throw new AppError('RIDER_ON_DELIVERY', 'Finish your current delivery first');

    await tx.rider.updateMany({
      where: { id: rider.id, status: { not: 'offline' } },
      data: { status: 'offline', version: { increment: 1 } },
    });
    if (offer) {
      const { count } = await tx.deliveryOffer.updateMany({
        where: { id: offer.id, status: 'offered' },
        data: { status: 'declined', respondedAt: now },
      });
      if (count) {
        await closeOfferAttempt(tx, offer.id, 'declined', 'went_offline', now);
        await reopenSearch(tx, offer.deliveryId);
        await offerNext(tx, redis, offer.deliveryId, s, now);
      }
    }
    const shifts = await tx.riderShift.findMany({
      where: { riderId: rider.id, endedAt: null },
      select: { id: true, startedAt: true },
    });
    for (const sh of shifts) {
      await tx.riderShift.update({
        where: { id: sh.id },
        data: {
          endedAt: now,
          onlineSeconds: Math.max(0, Math.floor((now.getTime() - sh.startedAt.getTime()) / 1000)),
        },
      });
    }
    return result(tx, rider.id);
  });
}
