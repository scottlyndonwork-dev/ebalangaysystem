import type { LatLng } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type { RedisClient } from '../../redis.js';
import { LocationKeys } from '../tracking/location.js';
import { DELIVERY_ACTIVE } from './legs.js';
import { type DispatchCandidate, effectiveTrustScore } from './ranking.js';
import type { DispatchSettings } from './settings.js';

/** GEOSEARCH result cap; ranking only needs the nearest few anyway. */
const GEO_COUNT = 200;

export const cooldownKey = (riderId: string) => `dispatch:cooldown:${riderId}`;

export async function setCooldown(redis: RedisClient, riderId: string, seconds: number) {
  if (seconds > 0) await redis.set(cooldownKey(riderId), '1', 'EX', seconds);
}

/** Riders within `radiusM` of a point, nearest first, with straight-line distance. */
export async function ridersNear(
  redis: RedisClient,
  at: LatLng,
  radiusM: number,
  count = GEO_COUNT,
): Promise<{ riderId: string; distanceM: number }[]> {
  const raw = (await redis.geosearch(
    LocationKeys.geo,
    'FROMLONLAT',
    at.lng,
    at.lat,
    'BYRADIUS',
    radiusM,
    'm',
    'ASC',
    'COUNT',
    count,
    'WITHDIST',
  )) as [string, string][];
  return raw.map(([riderId, d]) => ({ riderId, distanceM: Number(d) }));
}

/** Of these riders, those whose last ping is newer than `freshSeconds` and not on cooldown. */
async function freshAndAvailable(
  redis: RedisClient,
  riderIds: string[],
  freshSeconds: number,
  now: Date,
): Promise<Set<string>> {
  if (!riderIds.length) return new Set();
  const p = redis.pipeline();
  for (const id of riderIds) p.hget(LocationKeys.last(id), 'at').exists(cooldownKey(id));
  const res = (await p.exec()) ?? [];
  const minAt = now.getTime() - freshSeconds * 1000;
  const ok = new Set<string>();
  riderIds.forEach((id, i) => {
    const at = Number(res[i * 2]?.[1] ?? 0);
    const cooling = Number(res[i * 2 + 1]?.[1] ?? 0) > 0;
    if (at >= minAt && !cooling) ok.add(id);
  });
  return ok;
}

export interface CandidateQuery {
  store: LatLng;
  zoneId: string | null;
  radiusM: number;
  /** Riders already offered this job in the current round. */
  excludeRiderIds: readonly string[];
  /** COD cash this job adds to the rider's balance. */
  codCentavos: bigint;
  settings: DispatchSettings;
  now: Date;
}

/**
 * Riders who can take the job right now: near the store (Redis GEO), fresh ping, no cooldown,
 * approved, online or on a delivery with room for one more, working the store's zone, not
 * holding another open offer, and with COD headroom when the job carries cash.
 */
export async function findCandidates(
  db: Db | Tx,
  redis: RedisClient,
  q: CandidateQuery,
): Promise<DispatchCandidate[]> {
  const near = (await ridersNear(redis, q.store, q.radiusM)).filter(
    (r) => !q.excludeRiderIds.includes(r.riderId),
  );
  const ok = await freshAndAvailable(
    redis,
    near.map((r) => r.riderId),
    q.settings.dispatchPingFreshSeconds,
    q.now,
  );
  const ids = near.filter((r) => ok.has(r.riderId)).map((r) => r.riderId);
  if (!ids.length) return [];

  const riders = await db.rider.findMany({
    where: {
      id: { in: ids },
      verificationStatus: 'approved',
      status: { in: ['online', 'on_delivery'] },
      ...(q.zoneId ? { zones: { some: { zoneId: q.zoneId } } } : {}),
    },
    select: {
      id: true,
      ratingAverage: true,
      trustScore: true,
      trustScoreOverride: true,
      codBalanceCentavos: true,
      codLimitCentavos: true,
      _count: {
        select: {
          deliveries: { where: { status: { in: [...DELIVERY_ACTIVE] } } },
          offers: { where: { status: 'offered', expiresAt: { gt: q.now } } },
        },
      },
    },
  });
  const distance = new Map(near.map((r) => [r.riderId, r.distanceM]));
  return riders
    .filter(
      (r) =>
        r._count.deliveries < q.settings.dispatchMaxConcurrent &&
        r._count.offers === 0 &&
        (q.codCentavos === 0n || r.codBalanceCentavos + q.codCentavos <= r.codLimitCentavos),
    )
    .map((r) => ({
      riderId: r.id,
      distanceM: distance.get(r.id) ?? 0,
      rating: Number(r.ratingAverage),
      activeDeliveries: r._count.deliveries,
      trustScore: effectiveTrustScore(r.trustScore, r.trustScoreOverride),
    }));
}
