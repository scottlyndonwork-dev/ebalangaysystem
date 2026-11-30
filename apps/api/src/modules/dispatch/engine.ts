/**
 * Dispatch engine: turns due orders into deliveries, offers each delivery to one rider at a time,
 * expires unanswered offers, widens the search radius and finally escalates to ops. The DB is
 * the source of truth, so a restarted tick simply carries on. Every step is logged in
 * dispatch_attempts.
 */
import { randomUUID } from 'node:crypto';
import { formatCentavos, Rooms, SocketEvent } from '@ebalangay/shared';
import type { Logger } from 'pino';
import type { Db, Tx } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { haversineM } from '../../lib/geo.js';
import { writeEvent } from '../../lib/outbox.js';
import type { RedisClient } from '../../redis.js';
import { loadOrderOpsSettings } from '../orders/ops-settings.js';
import { ETA } from '../pricing/eta.js';
import { LocationKeys } from '../tracking/location.js';
import { tryBatch } from './batch.js';
import { findCandidates, ridersNear, setCooldown } from './candidates.js';
import { firstPickup, jobCodCentavos, jobOrders, type JobRow, loadJob, toJobOffer } from './job.js';
import { DELIVERY_DONE, DELIVERY_SEARCHING } from './legs.js';
import { isPeakTime, rankCandidates } from './ranking.js';
import { DISPATCH_LOOKAHEAD_MINUTES, dispatchAtFor, readyEstimate } from './schedule.js';
import { type DispatchSettings, loadDispatchSettings } from './settings.js';

export const DISPATCH_BATCH_SIZE = 100;
const LOCK_KEY = 'eb:dispatch:lock';
const LOCK_TTL_MS = 30_000;
const AWAITING_RIDER = ['confirmed', 'preparing', 'ready'] as const;

export interface DispatchDeps {
  db: Db;
  redis: RedisClient;
  log?: Logger;
}

/** Limit a tick to one zone (tests, simulation). Production runs unscoped. */
export interface DispatchScope {
  zoneId?: string;
}

export interface TickResult {
  locked: boolean;
  started: number;
  /** Of `started`: orders that joined an open delivery instead of opening one. */
  batched: number;
  expired: number;
  widened: number;
  escalated: number;
  offered: number;
}

export type OfferOutcome = 'offered' | 'none' | 'skip';

export interface StartOutcome {
  offer: OfferOutcome;
  batched: boolean;
}

// ---------- helpers ----------

export const lockDelivery = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${id}::uuid FOR UPDATE`;
const lockOrder = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;

/** Lock order rows in id order (same order everywhere, so concurrent jobs can't deadlock). */
export async function lockOrders(tx: Tx, ids: readonly string[]): Promise<void> {
  for (const id of [...ids].sort()) await lockOrder(tx, id);
}

const travelSecondsForM = (m: number) => Math.ceil((m * ETA.roadFactor) / (ETA.speedKmh / 3.6));

/** Round = radius step (1-based); escalated searches count one past the last radius. */
export function roundOf(
  d: { searchRadiusM: number | null; escalatedAt: Date | null },
  s: DispatchSettings,
): number {
  if (d.escalatedAt) return s.dispatchRadiiM.length + 1;
  const i = d.searchRadiusM === null ? 0 : s.dispatchRadiiM.indexOf(d.searchRadiusM);
  return i < 0 ? 1 : i + 1;
}

export async function logAttempt(
  tx: Tx,
  a: Omit<Prisma.DispatchAttemptUncheckedCreateInput, 'metadata'> & {
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await tx.dispatchAttempt.create({ data: { ...a, metadata: a.metadata ?? {} } });
}

/** Resolves the `offered` attempt row of an offer. */
export async function closeOfferAttempt(
  tx: Tx,
  offerId: string,
  outcome: 'accepted' | 'declined' | 'expired' | 'superseded',
  reason: string | null,
  now: Date,
): Promise<void> {
  await tx.dispatchAttempt.updateMany({
    where: { offerId, outcome: 'offered' },
    data: { outcome, reason, endedAt: now },
  });
}

/** Drive time of the nearest fresh rider to a store; fallback when nobody is around. */
async function nearestTravelSeconds(
  redis: RedisClient,
  store: { lat: number; lng: number },
  s: DispatchSettings,
  now: Date,
): Promise<number> {
  const cap = DISPATCH_LOOKAHEAD_MINUTES * 60;
  const maxRadius = Math.max(...s.dispatchRadiiM);
  const near = await ridersNear(redis, store, maxRadius, 10);
  if (near.length) {
    const p = redis.pipeline();
    for (const r of near) p.hget(LocationKeys.last(r.riderId), 'at');
    const res = (await p.exec()) ?? [];
    const minAt = now.getTime() - s.dispatchPingFreshSeconds * 1000;
    const i = res.findIndex((r) => Number(r[1] ?? 0) >= minAt);
    const hit = i >= 0 ? near[i] : undefined;
    if (hit) return Math.min(cap, travelSecondsForM(hit.distanceM));
  }
  return Math.min(cap, s.dispatchFallbackTravelMinutes * 60);
}

// ---------- offers ----------

/**
 * Offers a searching delivery to the best candidate in its current radius. Riders already
 * offered this round are skipped. Safe to call concurrently: the claim (searching → offered)
 * lets only one caller create the offer.
 */
export async function offerNext(
  tx: Tx,
  redis: RedisClient,
  deliveryId: string,
  s: DispatchSettings,
  now: Date,
  opts: { preferRiderId?: string | null } = {},
): Promise<OfferOutcome> {
  const d = await loadJob(tx, deliveryId);
  if (d.riderId || d.status !== 'searching') return 'skip';
  const store = firstPickup(d);
  const orders = jobOrders(d);
  const first = orders[0];
  if (!store || !first) return 'skip';
  const radiusM = d.searchRadiusM ?? s.dispatchRadiiM[0] ?? 3000;
  const since = d.searchStartedAt ?? d.createdAt;
  const round = roundOf(d, s);

  // A superseded offer (job changed under it) was never refused, so that rider stays eligible.
  const tried = await tx.deliveryOffer.findMany({
    where: { deliveryId, createdAt: { gte: since }, status: { not: 'superseded' } },
    select: { riderId: true },
  });
  const candidates = await findCandidates(tx, redis, {
    store,
    zoneId: d.zoneId,
    radiusM,
    excludeRiderIds: tried.map((t) => t.riderId),
    codCentavos: jobCodCentavos(d),
    settings: s,
    now,
  });
  const [top] = rankCandidates(candidates, {
    bandM: s.dispatchDistanceBandM,
    peak: isPeakTime(s.dispatchPeakWindows, now),
    peakTrustMin: s.dispatchPeakTrustMin,
    preferRiderId: opts.preferRiderId ?? null,
  });

  if (!top) {
    // Logged once per round, not every tick.
    const last = await tx.dispatchAttempt.findFirst({
      where: { deliveryId },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: { outcome: true, startedAt: true },
    });
    if (!(last?.outcome === 'no_candidates' && last.startedAt >= since)) {
      await logAttempt(tx, {
        deliveryId,
        orderId: first.id,
        round,
        radiusM,
        outcome: 'no_candidates',
        startedAt: now,
        endedAt: now,
        metadata: { excluded: tried.length },
      });
    }
    return 'none';
  }

  const claim = await tx.delivery.updateMany({
    where: { id: deliveryId, status: 'searching', riderId: null },
    data: { status: 'offered', version: { increment: 1 } },
  });
  if (!claim.count) return 'skip';

  const expiresAt = new Date(now.getTime() + s.dispatchOfferTimeoutSeconds * 1000);
  const offer = await tx.deliveryOffer.create({
    data: { deliveryId, riderId: top.riderId, expiresAt, createdAt: now },
  });
  await logAttempt(tx, {
    deliveryId,
    orderId: first.id,
    riderId: top.riderId,
    offerId: offer.id,
    round,
    radiusM,
    rank: top.rank,
    distanceM: Math.round(top.distanceM),
    outcome: 'offered',
    startedAt: now,
    metadata: { band: top.band, boosted: top.boosted, candidates: candidates.length },
  });
  await announceOffer(tx, d, offer, top.riderId, now);
  return 'offered';
}

async function announceOffer(
  tx: Tx,
  d: JobRow,
  offer: { id: string; expiresAt: Date },
  riderId: string,
  now: Date,
): Promise<void> {
  const rider = await tx.rider.findUniqueOrThrow({
    where: { id: riderId },
    select: { userId: true },
  });
  const payload = toJobOffer(d, offer);
  const batch = (payload.orders?.length ?? 1) > 1;
  const key = batch ? 'jobOfferBatch' : 'jobOffer';
  await writeEvent(tx, {
    event: SocketEvent.RIDER_JOB_OFFER,
    aggregateType: 'delivery_offer',
    aggregateId: offer.id,
    version: 1,
    data: payload,
    rooms: [Rooms.rider(riderId)],
    push: {
      userIds: [rider.userId],
      titleKey: `notifications:${key}.title`,
      bodyKey: `notifications:${key}.body`,
      params: {
        store: payload.merchantName,
        fee: formatCentavos(payload.riderFeeCentavos),
        count: payload.orders?.length ?? 1,
      },
      category: 'order',
      app: 'rider',
      dedupeKey: `offer:${offer.id}`,
    },
    occurredAt: now,
  });
}

// ---------- tick steps ----------

/**
 * Starts dispatch for one due order: joins an open delivery when it batches well, else opens a
 * searching delivery; then makes the next offer. Null: not (or no longer) due.
 */
export async function startOrder(
  tx: Tx,
  redis: RedisClient,
  orderId: string,
  s: DispatchSettings,
  now: Date,
): Promise<StartOutcome | null> {
  await lockOrder(tx, orderId);
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      riderId: true,
      dropoffLat: true,
      dropoffLng: true,
      riderEarningCentavos: true,
      merchant: { select: { lat: true, lng: true, zoneId: true } },
      deliveryLegs: {
        where: { delivery: { status: { notIn: [...DELIVERY_DONE] } } },
        select: { id: true },
        take: 1,
      },
    },
  });
  const awaiting = (AWAITING_RIDER as readonly string[]).includes(o.status);
  if (!awaiting || o.riderId || o.deliveryLegs.length) return null;
  if (o.dropoffLat === null || o.dropoffLng === null) return null;

  const store = { lat: o.merchant.lat, lng: o.merchant.lng };
  const dropoff = { lat: o.dropoffLat, lng: o.dropoffLng };
  if (o.merchant.zoneId) {
    const zoneId = o.merchant.zoneId;
    const riderEarningCentavos = o.riderEarningCentavos;
    const joined = await tryBatch(
      tx,
      redis,
      { id: o.id, zoneId, store, dropoff, riderEarningCentavos },
      s,
      now,
    );
    if (joined !== null) return { offer: joined, batched: true };
  }
  const d = await tx.delivery.create({
    data: {
      zoneId: o.merchant.zoneId,
      status: 'searching',
      distanceMeters: Math.round(haversineM(store, dropoff)),
      riderFeeCentavos: o.riderEarningCentavos,
      searchStartedAt: now,
      searchRadiusM: s.dispatchRadiiM[0] ?? 3000,
      createdAt: now,
      legs: {
        create: [
          { orderId, sequence: 1, kind: 'pickup', ...store },
          { orderId, sequence: 2, kind: 'dropoff', ...dropoff },
        ],
      },
    },
    select: { id: true },
  });
  return { offer: await offerNext(tx, redis, d.id, s, now), batched: false };
}

async function startDueOrders(
  deps: DispatchDeps,
  s: DispatchSettings,
  scope: DispatchScope,
  now: Date,
): Promise<{ started: number; batched: number; offered: number }> {
  const ops = await loadOrderOpsSettings(deps.db);
  const horizon = new Date(now.getTime() + DISPATCH_LOOKAHEAD_MINUTES * 60_000);
  const due = await deps.db.order.findMany({
    where: {
      status: { in: [...AWAITING_RIDER] },
      riderId: null,
      type: { not: 'pos' },
      dropoffLat: { not: null },
      OR: [{ dispatchAt: null }, { dispatchAt: { lte: horizon } }],
      deliveryLegs: { none: { delivery: { status: { notIn: [...DELIVERY_DONE] } } } },
      ...(scope.zoneId ? { merchant: { zoneId: scope.zoneId } } : {}),
    },
    select: {
      id: true,
      type: true,
      scheduledFor: true,
      confirmedAt: true,
      readyAt: true,
      prepTimeMinutes: true,
      merchant: { select: { lat: true, lng: true } },
    },
    orderBy: [{ dispatchAt: 'asc' }, { id: 'asc' }],
    take: DISPATCH_BATCH_SIZE,
  });

  const res = { started: 0, batched: 0, offered: 0 };
  for (const o of due) {
    if (!o.readyAt) {
      // Leave when the nearest rider would reach the store as the food is ready.
      const travel = await nearestTravelSeconds(deps.redis, o.merchant, s, now);
      const ready = readyEstimate(o, ops.scheduledDispatchBufferMinutes, now);
      if (dispatchAtFor(ready, travel) > now) continue;
    }
    const r = await deps.db.$transaction((tx) => startOrder(tx, deps.redis, o.id, s, now));
    if (r === null) continue;
    res.started++;
    if (r.batched) res.batched++;
    if (r.offer === 'offered') res.offered++;
  }
  return res;
}

async function expireOffers(
  deps: DispatchDeps,
  s: DispatchSettings,
  scope: DispatchScope,
  now: Date,
): Promise<{ expired: number; offered: number }> {
  const stale = await deps.db.deliveryOffer.findMany({
    where: {
      status: 'offered',
      expiresAt: { lte: now },
      ...(scope.zoneId ? { delivery: { zoneId: scope.zoneId } } : {}),
    },
    select: { id: true, deliveryId: true, riderId: true },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: DISPATCH_BATCH_SIZE,
  });
  const res = { expired: 0, offered: 0 };
  for (const o of stale) {
    const next = await deps.db.$transaction(async (tx) => {
      await lockDelivery(tx, o.deliveryId);
      const { count } = await tx.deliveryOffer.updateMany({
        where: { id: o.id, status: 'offered' },
        data: { status: 'expired', respondedAt: now },
      });
      if (!count) return null;
      await closeOfferAttempt(tx, o.id, 'expired', 'timeout', now);
      await reopenSearch(tx, o.deliveryId);
      await notifyOfferWithdrawn(tx, o, 'expired', now);
      return offerNext(tx, deps.redis, o.deliveryId, s, now);
    });
    if (next === null) continue;
    res.expired++;
    if (next === 'offered') res.offered++;
    await setCooldown(deps.redis, o.riderId, s.dispatchCooldownSeconds);
  }
  return res;
}

/** offered → searching once the outstanding offer is gone. */
export async function reopenSearch(tx: Tx, deliveryId: string): Promise<void> {
  await tx.delivery.updateMany({
    where: { id: deliveryId, status: 'offered', riderId: null },
    data: { status: 'searching', version: { increment: 1 } },
  });
}

/** Tells the rider their offer is no longer open (expired or withdrawn). */
export async function notifyOfferWithdrawn(
  tx: Tx,
  o: { id: string; deliveryId: string; riderId: string },
  reason: string,
  now: Date,
): Promise<void> {
  const leg = await tx.deliveryLeg.findFirst({
    where: { deliveryId: o.deliveryId },
    orderBy: { sequence: 'asc' },
    select: { orderId: true },
  });
  if (!leg) return;
  await writeEvent(tx, {
    event: SocketEvent.RIDER_JOB_CANCELLED,
    aggregateType: 'delivery_offer',
    aggregateId: o.id,
    version: 2,
    data: { deliveryId: o.deliveryId, orderId: leg.orderId, reason },
    rooms: [Rooms.rider(o.riderId)],
    occurredAt: now,
  });
}

type WidenOutcome = 'widened' | 'escalated' | 'restarted' | null;

/** A search round ran out: next radius, else escalate once, else start another max round. */
async function widenSearch(
  tx: Tx,
  deliveryId: string,
  s: DispatchSettings,
  now: Date,
): Promise<WidenOutcome> {
  const d = await tx.delivery.findUniqueOrThrow({
    where: { id: deliveryId },
    select: {
      riderId: true,
      status: true,
      searchRadiusM: true,
      searchStartedAt: true,
      escalatedAt: true,
      createdAt: true,
    },
  });
  const cutoff = now.getTime() - s.dispatchSearchTimeoutSeconds * 1000;
  if (d.riderId || !DELIVERY_SEARCHING.includes(d.status)) return null;
  if ((d.searchStartedAt ?? d.createdAt).getTime() > cutoff) return null;

  const radii = s.dispatchRadiiM;
  const current = d.searchRadiusM ?? radii[0] ?? 3000;
  const next = radii[radii.indexOf(current) + 1];
  const firstLeg = await tx.deliveryLeg.findFirst({
    where: { deliveryId, status: { not: 'skipped' } },
    orderBy: { sequence: 'asc' },
    select: { orderId: true },
  });
  const orderId = firstLeg?.orderId ?? null;

  if (next !== undefined) {
    await tx.delivery.update({
      where: { id: deliveryId },
      data: { searchRadiusM: next, searchStartedAt: now, version: { increment: 1 } },
    });
    await logAttempt(tx, {
      deliveryId,
      orderId,
      round: radii.indexOf(next) + 1,
      radiusM: next,
      outcome: 'radius_widened',
      startedAt: now,
      endedAt: now,
      metadata: { fromM: current },
    });
    return 'widened';
  }

  if (!d.escalatedAt) {
    const updated = await tx.delivery.update({
      where: { id: deliveryId },
      data: { escalatedAt: now, searchStartedAt: now, version: { increment: 1 } },
      include: { legs: { select: { orderId: true, status: true } } },
    });
    await logAttempt(tx, {
      deliveryId,
      orderId,
      round: radii.length + 1,
      radiusM: current,
      outcome: 'escalated',
      startedAt: now,
      endedAt: now,
    });
    const ids = [
      ...new Set(updated.legs.filter((l) => l.status !== 'skipped').map((l) => l.orderId)),
    ];
    const orders = await tx.order.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true, status: true, version: true },
    });
    const minutes = Math.floor((now.getTime() - d.createdAt.getTime()) / 60_000);
    for (const o of orders) {
      await writeEvent(tx, {
        event: SocketEvent.ADMIN_ORDER_ALERT,
        aggregateType: 'order',
        aggregateId: o.id,
        version: o.version,
        data: {
          orderId: o.id,
          code: o.code,
          status: o.status,
          kind: 'dispatch_failed',
          minutes,
          deliveryId,
        },
        rooms: [Rooms.admin()],
        occurredAt: now,
      });
    }
    return 'escalated';
  }

  // Already escalated: keep searching at the widest radius; riders tried before are eligible again.
  await tx.delivery.update({
    where: { id: deliveryId },
    data: { searchStartedAt: now, version: { increment: 1 } },
  });
  return 'restarted';
}

async function advanceSearches(
  deps: DispatchDeps,
  s: DispatchSettings,
  scope: DispatchScope,
  now: Date,
): Promise<{ widened: number; escalated: number; offered: number }> {
  const live = await deps.db.delivery.findMany({
    where: {
      riderId: null,
      status: { in: [...DELIVERY_SEARCHING] },
      ...(scope.zoneId ? { zoneId: scope.zoneId } : {}),
    },
    select: { id: true, status: true, searchStartedAt: true, createdAt: true },
    orderBy: [{ searchStartedAt: 'asc' }, { id: 'asc' }],
    take: DISPATCH_BATCH_SIZE,
  });
  const cutoff = now.getTime() - s.dispatchSearchTimeoutSeconds * 1000;
  const res = { widened: 0, escalated: 0, offered: 0 };
  for (const d of live) {
    const timedOut = (d.searchStartedAt ?? d.createdAt).getTime() <= cutoff;
    if (!timedOut && d.status !== 'searching') continue;
    const r = await deps.db.$transaction(async (tx) => {
      await lockDelivery(tx, d.id);
      const widened = timedOut ? await widenSearch(tx, d.id, s, now) : null;
      return { widened, offer: await offerNext(tx, deps.redis, d.id, s, now) };
    });
    if (r.widened === 'widened') res.widened++;
    if (r.widened === 'escalated') res.escalated++;
    if (r.offer === 'offered') res.offered++;
  }
  return res;
}

/**
 * One dispatch pass: start due orders, expire stale offers (and re-offer), widen timed-out
 * searches (and retry those without an offer). A Redis lock keeps replicas from overlapping.
 */
export async function dispatchTick(
  deps: DispatchDeps,
  now = new Date(),
  scope: DispatchScope = {},
): Promise<TickResult> {
  const result: TickResult = {
    locked: true,
    started: 0,
    batched: 0,
    expired: 0,
    widened: 0,
    escalated: 0,
    offered: 0,
  };
  const token = randomUUID();
  const lockKey = scope.zoneId ? `${LOCK_KEY}:${scope.zoneId}` : LOCK_KEY;
  if ((await deps.redis.set(lockKey, token, 'PX', LOCK_TTL_MS, 'NX')) !== 'OK') {
    return { ...result, locked: false };
  }
  try {
    const s = await loadDispatchSettings(deps.db);
    const st = await startDueOrders(deps, s, scope, now);
    result.started = st.started;
    result.batched = st.batched;
    const e = await expireOffers(deps, s, scope, now);
    result.expired = e.expired;
    const a = await advanceSearches(deps, s, scope, now);
    result.widened = a.widened;
    result.escalated = a.escalated;
    result.offered = st.offered + e.offered + a.offered;
    if (result.escalated) deps.log?.warn({ count: result.escalated }, 'dispatch escalated');
    return result;
  } finally {
    await deps.redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0",
      1,
      lockKey,
      token,
    );
  }
}
