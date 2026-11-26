import type { DeliveryLegKind, LatLng } from '@ebalangay/shared';
import { haversineM } from '../../lib/geo.js';
import { ETA } from '../pricing/eta.js';

export interface RouteStop {
  orderId: string;
  kind: DeliveryLegKind;
  location: LatLng;
}

export interface BatchCandidateOrder {
  orderId: string;
  pickup: LatLng;
  dropoff: LatLng;
}

export interface BatchPlanInput {
  /** The open delivery's stops in their current order. */
  existing: readonly RouteStop[];
  candidate: BatchCandidateOrder;
  pickupRadiusM: number;
  maxAddedSeconds: number;
  maxOrders: number;
}

export type BatchPlan =
  | { ok: true; stops: RouteStop[]; baseSeconds: number; seconds: number; addedSeconds: number }
  | { ok: false; reason: 'max_orders' | 'pickup_too_far' | 'too_slow' | 'invalid_route' };

/** Same road model as the order ETA: straight line x road factor at city speed. */
export function legSeconds(a: LatLng, b: LatLng): number {
  return (haversineM(a, b) * ETA.roadFactor) / (ETA.speedKmh / 3.6);
}

/** Drive time through the stops in order (from the first stop; dwell time not counted). */
export function routeSeconds(stops: readonly RouteStop[]): number {
  let total = 0;
  let prev: RouteStop | undefined;
  for (const s of stops) {
    if (prev) total += legSeconds(prev.location, s.location);
    prev = s;
  }
  return total;
}

/** Every order has exactly one pickup and one drop-off, pickup first. */
export function isValidSequence(stops: readonly RouteStop[]): boolean {
  const seen = new Map<string, { pickup: number; dropoff: number }>();
  for (const s of stops) {
    const e = seen.get(s.orderId) ?? { pickup: 0, dropoff: 0 };
    if (s.kind === 'pickup') {
      if (e.dropoff > 0) return false;
      e.pickup++;
    } else {
      if (e.pickup === 0) return false;
      e.dropoff++;
    }
    seen.set(s.orderId, e);
  }
  return [...seen.values()].every((e) => e.pickup === 1 && e.dropoff === 1);
}

/**
 * Fastest stop order with every pickup before its drop-off. Exhaustive search with
 * precedence pruning: fine for the few orders a batch holds ((2n)!/2^n orders: 90 for n=3).
 */
export function bestSequence(stops: readonly RouteStop[]): { stops: RouteStop[]; seconds: number } {
  let best: RouteStop[] = [];
  let bestSeconds = Number.POSITIVE_INFINITY;
  const used = new Array<boolean>(stops.length).fill(false);
  const picked = new Set<string>();
  const path: RouteStop[] = [];

  const walk = (elapsed: number) => {
    if (elapsed >= bestSeconds) return;
    if (path.length === stops.length) {
      best = [...path];
      bestSeconds = elapsed;
      return;
    }
    for (const [i, s] of stops.entries()) {
      if (used[i] || (s.kind === 'dropoff' && !picked.has(s.orderId))) continue;
      const prev = path[path.length - 1];
      const step = prev ? legSeconds(prev.location, s.location) : 0;
      used[i] = true;
      path.push(s);
      if (s.kind === 'pickup') picked.add(s.orderId);
      walk(elapsed + step);
      if (s.kind === 'pickup') picked.delete(s.orderId);
      path.pop();
      used[i] = false;
    }
  };
  walk(0);
  return { stops: best, seconds: bestSeconds };
}

/**
 * Can `candidate` join the open delivery? Its pickup must be near every existing pickup, and
 * the fastest combined route must add less than `maxAddedSeconds` than the current one.
 */
export function planBatch(input: BatchPlanInput): BatchPlan {
  const { existing, candidate } = input;
  if (!isValidSequence(existing)) return { ok: false, reason: 'invalid_route' };
  const orders = new Set(existing.map((s) => s.orderId));
  if (orders.has(candidate.orderId)) return { ok: false, reason: 'invalid_route' };
  if (orders.size + 1 > input.maxOrders) return { ok: false, reason: 'max_orders' };

  const pickups = existing.filter((s) => s.kind === 'pickup');
  if (pickups.some((p) => haversineM(p.location, candidate.pickup) > input.pickupRadiusM)) {
    return { ok: false, reason: 'pickup_too_far' };
  }

  const baseSeconds = routeSeconds(existing);
  const best = bestSequence([
    ...existing,
    { orderId: candidate.orderId, kind: 'pickup', location: candidate.pickup },
    { orderId: candidate.orderId, kind: 'dropoff', location: candidate.dropoff },
  ]);
  const addedSeconds = best.seconds - baseSeconds;
  if (addedSeconds >= input.maxAddedSeconds) return { ok: false, reason: 'too_slow' };
  return {
    ok: true,
    stops: best.stops,
    baseSeconds: Math.round(baseSeconds),
    seconds: Math.round(best.seconds),
    addedSeconds: Math.max(0, Math.round(addedSeconds)),
  };
}
