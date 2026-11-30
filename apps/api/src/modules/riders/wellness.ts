import type { Db } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { haversineM } from '../../lib/geo.js';
import type { RedisClient } from '../../redis.js';
import { DELIVERY_ACTIVE } from '../dispatch/legs.js';

export const WELLNESS_CHECK = 'wellness';
export const WELLNESS_TTL_S = 24 * 3600;

export const WellnessKeys = {
  /** Hash lat, lng, at (epoch ms): where the rider last moved more than the threshold. */
  anchor: (riderId: string) => `safety:anchor:${riderId}`,
  /** Epoch ms an unanswered "Are you okay?" was sent for this delivery. */
  ask: (deliveryId: string) => `safety:ok:${deliveryId}`,
  /** Once-only no_response alert per ask. */
  noResponse: (deliveryId: string, askedAt: number) =>
    `ops:alert:no_response:${deliveryId}:${askedAt}`,
};

/**
 * Location ingest: keeps the movement anchor while the rider is on a job. Moving past the
 * threshold restarts the still clock and counts as an answer to open "Are you okay?" checks.
 */
export async function trackMovement(
  redis: RedisClient,
  riderId: string,
  at: { lat: number; lng: number; at: number },
  job: { deliveryIds: readonly string[]; thresholdM: number } | null,
): Promise<void> {
  const key = WellnessKeys.anchor(riderId);
  // Off the job: drop the anchor so the next job starts a fresh still clock.
  if (!job) {
    await redis.del(key);
    return;
  }
  const a = await redis.hgetall(key);
  const moved =
    !a.lat || !a.lng || haversineM({ lat: Number(a.lat), lng: Number(a.lng) }, at) > job.thresholdM;
  if (!moved) return;
  const m = redis
    .multi()
    .hset(key, { lat: at.lat, lng: at.lng, at: at.at })
    .expire(key, WELLNESS_TTL_S);
  for (const d of job.deliveryIds) m.del(WellnessKeys.ask(d));
  await m.exec();
}

/**
 * POST /v1/rider/safety/ok: clears open checks on the rider's active deliveries (or the one
 * named) and restarts the still clock. Returns how many open checks it answered.
 */
export async function answerWellness(
  deps: { db: Db; redis: RedisClient },
  riderId: string,
  deliveryId: string | undefined,
  now = new Date(),
): Promise<number> {
  const { db, redis } = deps;
  const deliveries = await db.delivery.findMany({
    where: {
      riderId,
      status: { in: [...DELIVERY_ACTIVE] },
      ...(deliveryId ? { id: deliveryId } : {}),
    },
    select: { id: true },
  });
  if (deliveryId && !deliveries.length) throw new AppError('NOT_FOUND', 'Delivery not found');

  let answered = 0;
  for (const d of deliveries) {
    if (await redis.getdel(WellnessKeys.ask(d.id))) answered++;
  }
  const anchor = WellnessKeys.anchor(riderId);
  if (await redis.exists(anchor)) await redis.hset(anchor, 'at', now.getTime());

  if (answered) {
    const shift = await db.riderShift.findFirst({
      where: { riderId, endedAt: null },
      select: { id: true },
      orderBy: { startedAt: 'desc' },
    });
    await db.safetyCheck.create({
      data: { riderId, shiftId: shift?.id ?? null, type: WELLNESS_CHECK, passed: true },
    });
  }
  return answered;
}
