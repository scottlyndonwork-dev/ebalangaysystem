import { randomUUID } from 'node:crypto';
import { type JobOffer, Rooms, SocketEvent } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrderStatus } from '../src/generated/prisma/client.js';
import { cooldownKey } from '../src/modules/dispatch/candidates.js';
import { dispatchTick } from '../src/modules/dispatch/engine.js';
import { transitionOrder } from '../src/modules/orders/transitions.js';
import { LocationKeys } from '../src/modules/tracking/location.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
const fx = fixtures(() => ctx);
type Rider = Awaited<ReturnType<typeof fx.rider>>;
type Store = Awaited<ReturnType<typeof fx.store>>;

let zoneId = '';
const secs = (n: number, from: Date) => new Date(from.getTime() + n * 1000);
const tick = (at = new Date()) => dispatchTick({ db: db(), redis: ctx.app.redis }, at, { zoneId });

/** Metres north of the fixture centre (the store sits at 200 m). */
const north = (m: number) => ({ lat: fx.center.lat + m / 111_320, lng: fx.center.lng });

const move = (orderId: string, to: OrderStatus, actor: 'merchant' | 'rider', now?: Date) =>
  db().$transaction((tx) =>
    transitionOrder(tx, {
      orderId,
      to,
      actor,
      actorUserId: null,
      ...(to === 'confirmed' ? { data: { prepTimeMinutes: 15 } } : {}),
      now,
    }),
  );

/** A COD order placed through the API, walked to `until` by the merchant. */
async function order(s: Store, until: OrderStatus = 'ready') {
  const item = await fx.product(s.merchantId, { price: 10_000 });
  const c = await fx.customer();
  const cart = await api()
    .post('/v1/carts/items')
    .set(bearer(c.token))
    .send({ merchantId: s.merchantId, productId: item.id, quantity: 1 })
    .expect(200);
  const placed = await api()
    .post('/v1/orders')
    .set(bearer(c.token))
    .set('Idempotency-Key', randomUUID())
    .send({
      cartId: (cart.body as { id: string }).id,
      addressId: c.addressId,
      paymentMethod: 'cod',
    })
    .expect(201);
  const orderId = (placed.body as { id: string }).id;
  for (const to of ['confirmed', 'preparing', 'ready'] as const) {
    await move(orderId, to, 'merchant');
    if (to === until) break;
  }
  return orderId;
}

/** Approved, online rider in the current zone with a fresh ping `m` metres north. */
async function riderAt(m: number, at = new Date()): Promise<Rider> {
  const r = await fx.rider();
  await api()
    .post('/v1/rider/location')
    .set(bearer(r.token))
    .send({
      pings: [{ ...north(m), heading: 0, speedMps: 0, accuracyM: 5, recordedAt: at.toISOString() }],
    })
    .expect(200);
  return r;
}

const openOffer = (riderId: string) =>
  db().deliveryOffer.findFirst({ where: { riderId, status: 'offered' } });
const deliveryOf = async (orderId: string) =>
  must(
    await db().delivery.findFirst({
      where: { legs: { some: { orderId } } },
      include: { legs: { orderBy: { sequence: 'asc' } } },
    }),
    'delivery',
  );
const attempts = (deliveryId: string) =>
  db().dispatchAttempt.findMany({ where: { deliveryId }, orderBy: { startedAt: 'asc' } });
const accept = (r: Rider, offerId: string) =>
  api().post(`/v1/rider/offers/${offerId}/accept`).set(bearer(r.token));

beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});
// A zone per test: riders and searches from earlier tests can't leak in. Zones overlap (same
// centre), so the previous one is switched off for address lookups.
beforeEach(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('dispatch timing', () => {
  it('sets dispatch_at = ready − travel on accept, and ready pulls it to now', async () => {
    const s = await fx.store();
    const orderId = await order(s, 'confirmed');
    const o = must(await db().order.findUnique({ where: { id: orderId } }));
    const confirmedAt = must(o.confirmedAt).getTime();
    // 15 min prep − 8 min fallback travel.
    expect(must(o.dispatchAt).getTime()).toBe(confirmedAt + 7 * 60_000);

    // Not due yet: nothing starts.
    expect((await tick()).started).toBe(0);
    await move(orderId, 'preparing', 'merchant');
    const readyNow = new Date();
    await move(orderId, 'ready', 'merchant', readyNow);
    const ready = must(await db().order.findUnique({ where: { id: orderId } }));
    expect(ready.dispatchAt?.getTime()).toBe(readyNow.getTime());

    const r = await tick();
    expect(r.started).toBe(1);
    const d = await deliveryOf(orderId);
    expect(d).toMatchObject({ status: 'searching', searchRadiusM: 3000, riderId: null });
    expect(d.legs.map((l) => [l.kind, l.sequence])).toEqual([
      ['pickup', 1],
      ['dropoff', 2],
    ]);
    expect((await attempts(d.id)).map((a) => a.outcome)).toEqual(['no_candidates']);
    // A second tick neither duplicates the delivery nor re-logs the empty round.
    await tick();
    expect(await db().delivery.count({ where: { legs: { some: { orderId } } } })).toBe(1);
    expect(await attempts(d.id)).toHaveLength(1);
  });
});

describe('candidates and ranking', () => {
  it('offers the best eligible rider: GEO radius, freshness, zone, cooldown, rating band', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const nearLowRated = await riderAt(250); // 50 m, band 0
    const nearTopRated = await riderAt(600); // 400 m, band 0, better rating
    await db().rider.update({
      where: { id: nearTopRated.riderId },
      data: { ratingAverage: 4.9 },
    });
    await riderAt(1500); // band 2
    const cooling = await riderAt(210);
    await ctx.app.redis.set(cooldownKey(cooling.riderId), '1', 'EX', 60);
    const otherZone = await riderAt(205);
    await db().riderZone.deleteMany({ where: { riderId: otherZone.riderId } });
    const stale = await riderAt(220, new Date(Date.now() - 5 * 60_000));
    const offline = await riderAt(230);
    await db().rider.update({ where: { id: offline.riderId }, data: { status: 'offline' } });
    const outside = await riderAt(4000); // beyond the 3 km first radius

    await tick();
    const offer = must(await openOffer(nearTopRated.riderId), 'offer');
    for (const r of [nearLowRated, cooling, otherZone, stale, offline, outside]) {
      expect(await openOffer(r.riderId)).toBeNull();
    }
    const d = await deliveryOf(orderId);
    expect(d.status).toBe('offered');
    const [a] = await attempts(d.id);
    expect(a).toMatchObject({
      outcome: 'offered',
      riderId: nearTopRated.riderId,
      offerId: offer.id,
      rank: 1,
      round: 1,
      radiusM: 3000,
    });
    expect(a?.distanceM).toBeGreaterThan(350);
    expect(a?.distanceM).toBeLessThan(450);

    const evt = must(
      await db().outboxEvent.findFirst({
        where: { event: SocketEvent.RIDER_JOB_OFFER, aggregateId: offer.id },
      }),
    );
    expect(evt.rooms).toEqual([Rooms.rider(nearTopRated.riderId)]);
    expect(evt.push).toMatchObject({ app: 'rider', userIds: [nearTopRated.userId] });

    const mine = await api()
      .get('/v1/rider/offers/current')
      .set(bearer(nearTopRated.token))
      .expect(200);
    const job = (mine.body as { offer: JobOffer }).offer;
    expect(job).toMatchObject({ offerId: offer.id, orderId, deliveryId: d.id });
    expect(job.collectCentavos).toBeGreaterThan(0);
    const theirs = await api()
      .get('/v1/rider/offers/current')
      .set(bearer(nearLowRated.token))
      .expect(200);
    expect(theirs.body).toEqual({ offer: null });
  });
});

describe('timeouts and re-dispatch', () => {
  it('re-offers after an expiry and after a decline, with cooldowns', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const r1 = await riderAt(250);
    const r2 = await riderAt(900);
    const r3 = await riderAt(1700);
    const t0 = new Date();

    await tick(t0);
    const o1 = must(await openOffer(r1.riderId));
    // Still inside the 30 s window: nothing moves.
    expect((await tick(secs(20, t0))).expired).toBe(0);

    const r = await tick(secs(31, t0));
    expect(r).toMatchObject({ expired: 1, offered: 1 });
    expect((await db().deliveryOffer.findUnique({ where: { id: o1.id } }))?.status).toBe('expired');
    expect(await ctx.app.redis.exists(cooldownKey(r1.riderId))).toBe(1);
    const o2 = must(await openOffer(r2.riderId));
    expect(
      await db().outboxEvent.count({
        where: { event: SocketEvent.RIDER_JOB_CANCELLED, aggregateId: o1.id },
      }),
    ).toBe(1);
    // The expired offer can't be accepted any more.
    await accept(r1, o1.id).expect(409);

    await api()
      .post(`/v1/rider/offers/${o2.id}/decline`)
      .set(bearer(r2.token))
      .send({ reason: 'too_far' })
      .expect(204);
    // Next candidate is offered in the same transaction, without waiting for a tick.
    must(await openOffer(r3.riderId), 'offer to r3');
    expect(await ctx.app.redis.exists(cooldownKey(r2.riderId))).toBe(1);
    await api()
      .post(`/v1/rider/offers/${o2.id}/decline`)
      .set(bearer(r2.token))
      .send({ reason: 'too_far' })
      .expect(409);

    const d = await deliveryOf(orderId);
    // One row per offer (the clocks above mix injected and real time, so compare by rider).
    const log = await attempts(d.id);
    const byRider = new Map(log.map((a) => [a.riderId, a]));
    expect(log).toHaveLength(3);
    expect(byRider.get(r1.riderId)).toMatchObject({
      outcome: 'expired',
      rank: 1,
      reason: 'timeout',
    });
    expect(byRider.get(r1.riderId)?.endedAt).not.toBeNull();
    expect(byRider.get(r2.riderId)).toMatchObject({ outcome: 'declined', reason: 'too_far' });
    expect(byRider.get(r3.riderId)).toMatchObject({ outcome: 'offered', endedAt: null });
  });

  it('widens 3 → 5 → 8 km, escalates once, then keeps searching at the widest radius', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const t0 = new Date();
    await tick(t0);
    const d = await deliveryOf(orderId);

    expect((await tick(secs(91, t0))).widened).toBe(1);
    expect((await db().delivery.findUnique({ where: { id: d.id } }))?.searchRadiusM).toBe(5000);
    expect((await tick(secs(182, t0))).widened).toBe(1);
    expect((await tick(secs(273, t0))).escalated).toBe(1);
    const escalated = must(await db().delivery.findUnique({ where: { id: d.id } }));
    expect(escalated).toMatchObject({ searchRadiusM: 8000, status: 'searching' });
    expect(escalated.escalatedAt).not.toBeNull();
    const alert = must(
      await db().outboxEvent.findFirst({
        where: { event: SocketEvent.ADMIN_ORDER_ALERT, aggregateId: orderId },
      }),
    );
    expect(alert.rooms).toEqual([Rooms.admin()]);
    expect((alert.payload as { data: Record<string, unknown> }).data).toMatchObject({
      kind: 'dispatch_failed',
      deliveryId: d.id,
    });

    // Another timed-out round: no second escalation.
    expect((await tick(secs(364, t0))).escalated).toBe(0);
    const log = await attempts(d.id);
    expect(log.filter((a) => a.outcome === 'escalated')).toHaveLength(1);
    expect(log.filter((a) => a.outcome === 'radius_widened').map((a) => a.radiusM)).toEqual([
      5000, 8000,
    ]);

    // A rider 5 km out (only reachable at the widest radius) now gets it.
    const far = await riderAt(5200);
    // Its ping must look fresh on the simulated clock.
    await ctx.app.redis.hset(LocationKeys.last(far.riderId), 'at', secs(369, t0).getTime());
    await tick(secs(370, t0));
    must(await openOffer(far.riderId), 'offer at max radius');
  });
});

describe('accepting', () => {
  it('two riders accepting at once: exactly one wins', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const r1 = await riderAt(250);
    const r2 = await riderAt(300);
    await tick();
    const o1 = must(await openOffer(r1.riderId));
    // Simulate a stale second offer for the same job (e.g. one in flight during a re-plan).
    const o2 = await db().deliveryOffer.create({
      data: { deliveryId: o1.deliveryId, riderId: r2.riderId, expiresAt: secs(30, new Date()) },
    });

    const res = await Promise.all([accept(r1, o1.id), accept(r2, o2.id)]);
    expect(res.map((x) => x.status).sort()).toEqual([200, 409]);
    const winner = res[0]?.status === 200 ? r1 : r2;

    const o = must(await db().order.findUnique({ where: { id: orderId } }));
    expect(o).toMatchObject({ status: 'rider_assigned', riderId: winner.riderId });
    const d = await deliveryOf(orderId);
    expect(d).toMatchObject({ status: 'assigned', riderId: winner.riderId });
    expect((await db().rider.findUnique({ where: { id: winner.riderId } }))?.status).toBe(
      'on_delivery',
    );
    expect(await db().order.count({ where: { id: orderId, riderId: { not: null } } })).toBe(1);
  });

  it('a double tap on the same offer assigns once', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const r = await riderAt(250);
    await tick();
    const offer = must(await openOffer(r.riderId));
    const res = await Promise.all([accept(r, offer.id), accept(r, offer.id)]);
    expect(res.map((x) => x.status).sort()).toEqual([200, 409]);
    const ok = must(res.find((x) => x.status === 200));
    expect(ok.body).toMatchObject({ status: 'assigned', orders: [{ orderId }] });
    const d = await deliveryOf(orderId);
    expect(
      (await attempts(d.id)).filter((a) => a.outcome === 'accepted').map((a) => a.riderId),
    ).toEqual([r.riderId]);
    expect(
      await db().orderStatusHistory.count({ where: { orderId, toStatus: 'rider_assigned' } }),
    ).toBe(1);
  });

  it('drives the delivery from its legs and frees the rider when done', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const r = await riderAt(250);
    await tick();
    await accept(r, must(await openOffer(r.riderId)).id).expect(200);

    await move(orderId, 'rider_at_merchant', 'rider');
    let d = await deliveryOf(orderId);
    expect(d.status).toBe('at_merchant');
    expect(d.legs[0]?.status).toBe('arrived');
    await move(orderId, 'picked_up', 'rider');
    d = await deliveryOf(orderId);
    expect(d.status).toBe('picked_up');
    expect(d.legs.map((l) => l.status)).toEqual(['completed', 'pending']);
    await move(orderId, 'on_the_way', 'rider');
    await move(orderId, 'delivered', 'rider');
    d = await deliveryOf(orderId);
    expect(d.status).toBe('delivered');
    expect(d.completedAt).not.toBeNull();
    expect(d.legs.map((l) => l.status)).toEqual(['completed', 'completed']);
    expect((await db().rider.findUnique({ where: { id: r.riderId } }))?.status).toBe('online');
  });
});

describe('cancellation during search', () => {
  it('withdraws the open offer and closes the delivery', async () => {
    const s = await fx.store();
    const orderId = await order(s);
    const r = await riderAt(250);
    await tick();
    const offer = must(await openOffer(r.riderId));

    await move(orderId, 'cancelled', 'merchant');
    const d = await deliveryOf(orderId);
    expect(d.status).toBe('cancelled');
    expect(d.legs.every((l) => l.status === 'skipped')).toBe(true);
    expect((await db().deliveryOffer.findUnique({ where: { id: offer.id } }))?.status).toBe(
      'superseded',
    );
    expect((await attempts(d.id)).map((a) => a.outcome)).toEqual(['superseded']);
    expect(
      await db().outboxEvent.count({
        where: { event: SocketEvent.RIDER_JOB_CANCELLED, aggregateId: offer.id },
      }),
    ).toBe(1);
    await accept(r, offer.id).expect(409);
    // A closed order is never picked up again.
    expect((await tick()).started).toBe(0);
  });
});
