import type { LatLng } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  bestSequence,
  isValidSequence,
  legSeconds,
  planBatch,
  routeSeconds,
  type RouteStop,
} from './batching.js';

// Butuan City; 0.009° latitude ~ 1 km.
const BASE = { lat: 8.95, lng: 125.54 };
const at = (northKm: number, eastKm = 0): LatLng => ({
  lat: BASE.lat + northKm * 0.008993,
  lng: BASE.lng + eastKm * 0.009107,
});
const P = (orderId: string, loc: LatLng): RouteStop => ({ orderId, kind: 'pickup', location: loc });
const D = (orderId: string, loc: LatLng): RouteStop => ({
  orderId,
  kind: 'dropoff',
  location: loc,
});
const single = (orderId: string, pickup: LatLng, dropoff: LatLng) => [
  P(orderId, pickup),
  D(orderId, dropoff),
];
const opts = { pickupRadiusM: 1000, maxAddedSeconds: 600, maxOrders: 2 };

/** All precedence-valid permutations, for checking bestSequence against brute force. */
function permutations(stops: RouteStop[]): RouteStop[][] {
  if (stops.length === 0) return [[]];
  return stops.flatMap((s, i) =>
    permutations([...stops.slice(0, i), ...stops.slice(i + 1)]).map((rest) => [s, ...rest]),
  );
}
const allValid = (stops: RouteStop[]) => permutations(stops).filter(isValidSequence);

describe('route timing', () => {
  it('uses the ETA road model (x1.3 at 20 km/h)', () => {
    expect(legSeconds(at(0), at(1))).toBeCloseTo(234, 0);
    expect(routeSeconds(single('a', at(0), at(1)))).toBeCloseTo(234, 0);
    expect(routeSeconds([])).toBe(0);
  });
});

describe('isValidSequence', () => {
  it('requires one pickup before one drop-off per order', () => {
    expect(isValidSequence([P('a', at(0)), P('b', at(0)), D('b', at(1)), D('a', at(1))])).toBe(
      true,
    );
    expect(isValidSequence([D('a', at(1)), P('a', at(0))])).toBe(false);
    expect(isValidSequence([P('a', at(0))])).toBe(false);
    expect(isValidSequence([P('a', at(0)), P('a', at(0)), D('a', at(1))])).toBe(false);
  });
});

describe('bestSequence', () => {
  it('matches brute force and keeps pickups before drop-offs', () => {
    const stops = [
      P('a', at(0)),
      D('a', at(3, 1)),
      P('b', at(0.4, 0.2)),
      D('b', at(1.5, 0.5)),
      P('c', at(-0.3)),
      D('c', at(2.5, -0.5)),
    ];
    const best = bestSequence(stops);
    const brute = Math.min(...allValid(stops).map(routeSeconds));
    expect(isValidSequence(best.stops)).toBe(true);
    expect(best.stops).toHaveLength(6);
    expect(best.seconds).toBeCloseTo(brute, 6);
  });
});

describe('planBatch', () => {
  it('batches nearby pickups with drop-offs on the same way', () => {
    const plan = planBatch({
      ...opts,
      existing: single('a', at(0), at(3)),
      candidate: { orderId: 'b', pickup: at(0.3), dropoff: at(2, 0.2) },
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.stops.map((s) => `${s.kind[0]}${s.orderId}`)).toEqual(['pa', 'pb', 'db', 'da']);
    expect(plan.addedSeconds).toBeLessThan(600);
    expect(plan.seconds - plan.baseSeconds).toBeCloseTo(plan.addedSeconds, -1);
  });

  it('refuses pickups more than the radius apart', () => {
    const plan = planBatch({
      ...opts,
      existing: single('a', at(0), at(3)),
      candidate: { orderId: 'b', pickup: at(1.2), dropoff: at(3) },
    });
    expect(plan).toEqual({ ok: false, reason: 'pickup_too_far' });
  });

  it('refuses drop-offs in opposite directions (too much added time)', () => {
    const plan = planBatch({
      ...opts,
      existing: single('a', at(0), at(3)),
      candidate: { orderId: 'b', pickup: at(0.2), dropoff: at(-3) },
    });
    expect(plan).toEqual({ ok: false, reason: 'too_slow' });
  });

  it('requires the added time to be strictly under the limit', () => {
    const input = {
      ...opts,
      existing: single('a', at(0), at(2)),
      candidate: { orderId: 'b', pickup: at(0), dropoff: at(2) },
    };
    expect(planBatch({ ...input, maxAddedSeconds: 0 })).toEqual({ ok: false, reason: 'too_slow' });
    expect(planBatch({ ...input, maxAddedSeconds: 1 })).toMatchObject({
      ok: true,
      addedSeconds: 0,
    });
  });

  it('caps the number of orders', () => {
    const plan = planBatch({
      ...opts,
      existing: [P('a', at(0)), P('b', at(0.1)), D('b', at(1)), D('a', at(2))],
      candidate: { orderId: 'c', pickup: at(0.1), dropoff: at(1.5) },
    });
    expect(plan).toEqual({ ok: false, reason: 'max_orders' });
    expect(
      planBatch({
        ...opts,
        maxOrders: 3,
        existing: [P('a', at(0)), P('b', at(0.1)), D('b', at(1)), D('a', at(2))],
        candidate: { orderId: 'c', pickup: at(0.1), dropoff: at(1.5) },
      }).ok,
    ).toBe(true);
  });

  it('rejects a broken route or an order already in it', () => {
    const existing = single('a', at(0), at(2));
    expect(
      planBatch({ ...opts, existing, candidate: { orderId: 'a', pickup: at(0), dropoff: at(2) } }),
    ).toEqual({ ok: false, reason: 'invalid_route' });
    expect(
      planBatch({
        ...opts,
        existing: [D('a', at(2)), P('a', at(0))],
        candidate: { orderId: 'b', pickup: at(0), dropoff: at(2) },
      }),
    ).toEqual({ ok: false, reason: 'invalid_route' });
  });
});
