/**
 * Multi-stop batching: a newly due order joins an open (still searching) delivery when its pickup
 * is near the delivery's pickups and the best combined route adds little time. The legs are
 * re-sequenced; an outstanding offer is withdrawn and re-made, with that rider ranked first.
 */
import type { LatLng } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { haversineM } from '../../lib/geo.js';
import type { RedisClient } from '../../redis.js';
import { type BatchPlan, planBatch, type RouteStop } from './batching.js';
import { lockDelivery, logAttempt, type OfferOutcome, offerNext, roundOf } from './engine.js';
import { DELIVERY_SEARCHING, withdrawOffers } from './legs.js';
import type { DispatchSettings } from './settings.js';

/** Open deliveries looked at per new order (a zone rarely has more searching at once). */
const MAX_OPEN = 50;

export interface BatchableOrder {
  id: string;
  zoneId: string;
  store: LatLng;
  dropoff: LatLng;
  riderEarningCentavos: bigint;
}

type OpenDelivery = {
  id: string;
  status: string;
  riderId: string | null;
  escalatedAt: Date | null;
  searchRadiusM: number | null;
  legs: {
    id: string;
    orderId: string;
    kind: string;
    status: string;
    lat: number;
    lng: number;
  }[];
};

const openSelect = {
  id: true,
  status: true,
  riderId: true,
  escalatedAt: true,
  searchRadiusM: true,
  legs: {
    orderBy: { sequence: 'asc' },
    select: { id: true, orderId: true, kind: true, status: true, lat: true, lng: true },
  },
} as const;

const stopsOf = (d: OpenDelivery): RouteStop[] =>
  d.legs
    .filter((l) => l.status !== 'skipped')
    .map((l) => ({
      orderId: l.orderId,
      kind: l.kind as RouteStop['kind'],
      location: { lat: l.lat, lng: l.lng },
    }));

function plan(d: OpenDelivery, o: BatchableOrder, s: DispatchSettings): BatchPlan {
  return planBatch({
    existing: stopsOf(d),
    candidate: { orderId: o.id, pickup: o.store, dropoff: o.dropoff },
    pickupRadiusM: s.dispatchBatchPickupRadiusM,
    maxAddedSeconds: s.dispatchBatchMaxAddedMinutes * 60,
    maxOrders: s.dispatchBatchMaxOrders,
  });
}

const joinable = (d: OpenDelivery) =>
  d.riderId === null && d.escalatedAt === null && DELIVERY_SEARCHING.includes(d.status as never);

const routeMeters = (stops: readonly RouteStop[]) =>
  stops.reduce((m, st, i) => {
    const prev = stops[i - 1];
    return prev ? m + haversineM(prev.location, st.location) : m;
  }, 0);

/**
 * Tries to add `o` to an open delivery in its zone. Returns the follow-up offer outcome when it
 * joined one, null when no delivery fits (the caller then opens a new one). Escalated searches
 * are left alone: they are already short of riders. Caller holds the order lock.
 */
export async function tryBatch(
  tx: Tx,
  redis: RedisClient,
  o: BatchableOrder,
  s: DispatchSettings,
  now: Date,
): Promise<OfferOutcome | null> {
  if (s.dispatchBatchMaxOrders < 2) return null;
  const open: OpenDelivery[] = await tx.delivery.findMany({
    where: {
      zoneId: o.zoneId,
      riderId: null,
      escalatedAt: null,
      status: { in: [...DELIVERY_SEARCHING] },
    },
    select: openSelect,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: MAX_OPEN,
  });
  const ranked = open
    .map((d) => ({ d, p: plan(d, o, s) }))
    .flatMap((x) => (x.p.ok ? [{ id: x.d.id, added: x.p.addedSeconds }] : []))
    .sort((a, b) => a.added - b.added);
  const best = ranked[0];
  if (!best) return null;

  // Re-check under the lock: an accept or another batch may have got there first.
  await lockDelivery(tx, best.id);
  const d: OpenDelivery = await tx.delivery.findUniqueOrThrow({
    where: { id: best.id },
    select: openSelect,
  });
  const p = joinable(d) ? plan(d, o, s) : null;
  if (!p?.ok) return null;

  // (delivery_id, sequence) is unique: park the old numbers out of the way first.
  await tx.$executeRaw`UPDATE delivery_legs SET sequence = -sequence WHERE delivery_id = ${d.id}::uuid`;
  const legId = new Map(d.legs.map((l) => [`${l.orderId}:${l.kind}`, l.id]));
  let seq = 0;
  for (const st of p.stops) {
    seq++;
    const id = legId.get(`${st.orderId}:${st.kind}`);
    if (id) {
      await tx.deliveryLeg.update({ where: { id }, data: { sequence: seq } });
    } else {
      await tx.deliveryLeg.create({
        data: {
          deliveryId: d.id,
          orderId: st.orderId,
          kind: st.kind,
          sequence: seq,
          ...st.location,
        },
      });
    }
  }
  for (const l of d.legs.filter((x) => x.status === 'skipped')) {
    await tx.deliveryLeg.update({ where: { id: l.id }, data: { sequence: ++seq } });
  }
  await tx.delivery.update({
    where: { id: d.id },
    data: {
      distanceMeters: Math.round(routeMeters(p.stops)),
      riderFeeCentavos: { increment: o.riderEarningCentavos },
      version: { increment: 1 },
    },
  });

  const existingOrders = [...new Set(stopsOf(d).map((x) => x.orderId))];
  await logAttempt(tx, {
    deliveryId: d.id,
    orderId: o.id,
    round: roundOf(d, s),
    radiusM: d.searchRadiusM ?? s.dispatchRadiiM[0] ?? 3000,
    outcome: 'batched',
    startedAt: now,
    endedAt: now,
    metadata: {
      withOrderIds: existingOrders,
      baseSeconds: p.baseSeconds,
      routeSeconds: p.seconds,
      addedSeconds: p.addedSeconds,
    },
  });

  // The offered rider saw a different job: withdraw it and offer the new one to them first.
  let preferRiderId: string | null = null;
  if (d.status === 'offered') {
    const offer = await tx.deliveryOffer.findFirst({
      where: { deliveryId: d.id, status: 'offered' },
      select: { riderId: true },
    });
    preferRiderId = offer?.riderId ?? null;
    await withdrawOffers(tx, d.id, existingOrders[0] ?? o.id, 'batched', now);
  }
  return offerNext(tx, redis, d.id, s, now, { preferRiderId });
}
