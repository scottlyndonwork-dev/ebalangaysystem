import type { DeclineOfferInput, JobOffer, RiderJob } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import type { RedisClient } from '../../redis.js';
import { transitionOrder } from '../orders/transitions.js';
import { setCooldown } from './candidates.js';
import { closeOfferAttempt, lockDelivery, lockOrders, offerNext, reopenSearch } from './engine.js';
import { loadJob, toJobOffer, toRiderJob } from './job.js';
import { DELIVERY_ACTIVE, DELIVERY_SEARCHING } from './legs.js';
import { loadDispatchSettings } from './settings.js';

const gone = () => new AppError('OFFER_UNAVAILABLE', 'This job is no longer available');

/** The calling rider (must be approved). */
export async function riderOf(db: Db | Tx, userId: string) {
  const rider = await db.rider.findUnique({
    where: { userId },
    select: { id: true, verificationStatus: true },
  });
  if (rider?.verificationStatus !== 'approved') {
    throw new AppError('FORBIDDEN', 'Only approved riders can take jobs');
  }
  return rider;
}

async function ownOffer(db: Db | Tx, riderId: string, offerId: string) {
  const offer = await db.deliveryOffer.findFirst({
    where: { id: offerId, riderId },
    select: { id: true, deliveryId: true, riderId: true, status: true, expiresAt: true },
  });
  if (!offer) throw new AppError('NOT_FOUND', 'Offer not found');
  return offer;
}

export async function currentOffer(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<JobOffer | null> {
  const rider = await riderOf(db, userId);
  const offer = await db.deliveryOffer.findFirst({
    where: { riderId: rider.id, status: 'offered', expiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, deliveryId: true, expiresAt: true },
  });
  if (!offer) return null;
  return toJobOffer(await loadJob(db, offer.deliveryId), offer);
}

/**
 * Accepts an offer. Two riders (or two taps) racing for the same job: the conditional updates
 * on the offer and on the delivery let exactly one through; the other gets OFFER_UNAVAILABLE.
 */
export async function acceptOffer(
  deps: { db: Db },
  userId: string,
  offerId: string,
  now = new Date(),
): Promise<RiderJob> {
  const { db } = deps;
  const rider = await riderOf(db, userId);
  const offer = await ownOffer(db, rider.id, offerId);
  const s = await loadDispatchSettings(db);

  return db.$transaction(async (tx) => {
    const legs = await tx.deliveryLeg.findMany({
      where: { deliveryId: offer.deliveryId, status: { not: 'skipped' } },
      select: { orderId: true },
    });
    const orderIds = [...new Set(legs.map((l) => l.orderId))];
    await lockOrders(tx, orderIds);
    await lockDelivery(tx, offer.deliveryId);
    await tx.$queryRaw`SELECT id FROM riders WHERE id = ${rider.id}::uuid FOR UPDATE`;

    const won = await tx.deliveryOffer.updateMany({
      where: { id: offer.id, status: 'offered', expiresAt: { gt: now } },
      data: { status: 'accepted', respondedAt: now },
    });
    if (!won.count) throw gone();
    const active = await tx.delivery.count({
      where: { riderId: rider.id, status: { in: [...DELIVERY_ACTIVE] } },
    });
    if (active >= s.dispatchMaxConcurrent) {
      throw new AppError('OFFER_UNAVAILABLE', 'Finish a current job before taking another');
    }
    const assigned = await tx.delivery.updateMany({
      where: { id: offer.deliveryId, riderId: null, status: { in: [...DELIVERY_SEARCHING] } },
      data: {
        riderId: rider.id,
        status: 'assigned',
        assignedAt: now,
        version: { increment: 1 },
      },
    });
    if (!assigned.count) throw gone();
    await closeOfferAttempt(tx, offer.id, 'accepted', null, now);

    for (const orderId of orderIds) {
      await transitionOrder(tx, {
        orderId,
        to: 'rider_assigned',
        actor: 'system',
        actorUserId: null,
        reason: 'offer_accepted',
        data: { riderId: rider.id },
        now,
      });
    }
    await tx.rider.update({
      where: { id: rider.id },
      data: { status: 'on_delivery', version: { increment: 1 } },
    });
    return toRiderJob(await loadJob(tx, offer.deliveryId));
  });
}

/** Declines an offer; the next candidate gets it in the same transaction. */
export async function declineOffer(
  deps: { db: Db; redis: RedisClient },
  userId: string,
  offerId: string,
  input: DeclineOfferInput,
  now = new Date(),
): Promise<void> {
  const { db, redis } = deps;
  const rider = await riderOf(db, userId);
  const offer = await ownOffer(db, rider.id, offerId);
  const s = await loadDispatchSettings(db);
  const reason = input.note ? `${input.reason}: ${input.note}` : input.reason;

  await db.$transaction(async (tx) => {
    await lockDelivery(tx, offer.deliveryId);
    const { count } = await tx.deliveryOffer.updateMany({
      where: { id: offer.id, status: 'offered' },
      data: { status: 'declined', respondedAt: now },
    });
    if (!count) throw gone();
    await closeOfferAttempt(tx, offer.id, 'declined', reason, now);
    await reopenSearch(tx, offer.deliveryId);
    await offerNext(tx, redis, offer.deliveryId, s, now);
  });
  await setCooldown(redis, rider.id, s.dispatchCooldownSeconds);
}
