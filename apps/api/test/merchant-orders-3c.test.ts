/** Phase 3C store APIs: order details for the board, mark ready, timeline, CSV, customers, reviews. */
import { randomUUID } from 'node:crypto';
import type {
  Cart,
  CursorPage,
  MerchantOrder,
  MerchantReview,
  Order,
  OrderRiderLocation,
  OrderTimeline,
  RatingTrend,
  StoreCustomer,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assignRider } from '../src/modules/orders/dispatch.js';
import { LocationKeys } from '../src/modules/tracking/location.js';
import { bearer, fixtures } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
const fx = fixtures(() => ctx);

type Store = Awaited<ReturnType<typeof fx.store>>;
type Customer = Awaited<ReturnType<typeof fx.customer>>;

async function place(c: Customer, s: Store, productId: string): Promise<Order> {
  const cart = (
    await api()
      .post('/v1/carts/items')
      .set(bearer(c.token))
      .send({ merchantId: s.merchantId, productId, quantity: 2 })
      .expect(200)
  ).body as Cart;
  const res = await api()
    .post('/v1/orders')
    .set(bearer(c.token))
    .set('Idempotency-Key', randomUUID())
    .send({ cartId: cart.id, addressId: c.addressId, paymentMethod: 'cod' })
    .expect(201);
  return res.body as Order;
}

const post = (s: Store, orderId: string, action: string, body: object, token = s.owner) =>
  api().post(`${s.base}/orders/${orderId}/${action}`).set(bearer(token)).send(body);
const get = <T>(s: Store, path: string, token = s.owner) =>
  api()
    .get(`${s.base}${path}`)
    .set(bearer(token))
    .then((r) => ({ status: r.status, body: r.body as T, text: r.text, headers: r.headers }));

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

describe('orders for the board', () => {
  let s: Store;
  let c: Customer;
  let productId: string;

  beforeAll(async () => {
    s = await fx.store();
    c = await fx.customer();
    productId = (await fx.product(s.merchantId)).id;
    await db().user.update({
      where: { id: c.userId },
      data: { firstName: 'Maria', lastName: 'Santos' },
    });
  });

  it('adds the first name, order count and rider to each order', async () => {
    const first = await place(c, s, productId);
    const second = await place(c, s, productId);
    // An unpaid checkout never reached the store and isn't counted.
    await fx.pastOrder(s.merchantId, c.userId, { status: 'pending_payment', placedAt: null });
    const r = await fx.rider();
    await post(s, first.id, 'accept', { version: first.version, prepTimeMinutes: 10 }).expect(200);
    await db().$transaction((tx) =>
      assignRider(tx, { orderId: first.id, riderId: r.riderId, actor: 'system' }),
    );

    // The unpaid fixture row has no items, so it stays out of the list.
    const list = await get<CursorPage<MerchantOrder>>(
      s,
      '/orders?limit=10&status=placed&status=rider_assigned',
    );
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const a = list.body.items.find((o) => o.id === first.id);
    const b = list.body.items.find((o) => o.id === second.id);
    expect(a).toMatchObject({
      customerFirstName: 'Maria',
      customerName: 'Maria Santos',
      customerOrderCount: 2,
      rider: { id: r.riderId, vehicleType: 'motorcycle' },
      status: 'rider_assigned',
      readyAt: null,
    });
    expect(a?.confirmedAt).not.toBeNull();
    expect(b).toMatchObject({ customerOrderCount: 2, rider: null });
  });

  it('filters by payment method and code', async () => {
    const o = await place(c, s, productId);
    const byCode = await get<CursorPage<MerchantOrder>>(
      s,
      `/orders?code=${o.code.slice(0, 6).toLowerCase()}`,
    );
    expect(byCode.body.items.map((x) => x.id)).toContain(o.id);
    const gcash = await get<CursorPage<MerchantOrder>>(s, '/orders?paymentMethod=gcash');
    expect(gcash.body.items).toEqual([]);
  });

  it('marks ready through the state machine, and only once', async () => {
    const o = await place(c, s, productId);
    const accepted = (await post(s, o.id, 'accept', { version: o.version }).expect(200))
      .body as MerchantOrder;
    expect((await post(s, o.id, 'ready', { version: o.version })).status).toBe(409);

    const ready = (await post(s, o.id, 'ready', { version: accepted.version }).expect(200))
      .body as MerchantOrder;
    expect(ready.status).toBe('ready');
    expect(ready.readyAt).not.toBeNull();
    const history = await db().orderStatusHistory.findMany({
      where: { orderId: o.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((h) => h.toStatus)).toEqual(['placed', 'confirmed', 'preparing', 'ready']);

    const again = await post(s, o.id, 'ready', { version: ready.version });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('records ready without a status change once a rider is coming', async () => {
    const o = await place(c, s, productId);
    const accepted = (await post(s, o.id, 'accept', { version: o.version }).expect(200))
      .body as MerchantOrder;
    const r = await fx.rider();
    await db().$transaction((tx) =>
      assignRider(tx, { orderId: o.id, riderId: r.riderId, actor: 'system' }),
    );
    const before = await db().order.findUniqueOrThrow({ where: { id: o.id } });
    expect(before.version).toBeGreaterThan(accepted.version);
    // The kitchen tablet still holds the version from before the rider came.
    expect((await post(s, o.id, 'ready', { version: accepted.version })).status).toBe(409);

    const events = await db().outboxEvent.count({ where: { aggregateId: o.id } });
    const ready = (await post(s, o.id, 'ready', { version: before.version }).expect(200))
      .body as MerchantOrder;
    expect(ready).toMatchObject({ status: 'rider_assigned', version: before.version + 1 });
    expect(ready.readyAt).not.toBeNull();
    const event = await db().outboxEvent.findFirstOrThrow({
      where: { aggregateId: o.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(await db().outboxEvent.count({ where: { aggregateId: o.id } })).toBe(events + 1);
    expect(event.event).toBe('order.updated');
    expect(event.rooms).toEqual(expect.arrayContaining([`order:${o.id}`, `user:${c.userId}`]));

    const timeline = await get<OrderTimeline>(s, `/orders/${o.id}/timeline`);
    expect(timeline.body.entries.map((e) => (e.kind === 'status' ? e.to : e.kind))).toEqual([
      'placed',
      'confirmed',
      'rider_assigned',
      'ready',
    ]);
  });

  it('puts prep updates in the timeline, oldest first', async () => {
    const o = await place(c, s, productId);
    await post(s, o.id, 'accept', { version: o.version }).expect(200);
    await post(s, o.id, 'prep', { prepUpdate: 'almost_ready', etaMinutes: 5 }).expect(200);
    const timeline = await get<OrderTimeline>(s, `/orders/${o.id}/timeline`);
    expect(timeline.body.entries.at(-1)).toMatchObject({
      kind: 'prep',
      prepUpdate: 'almost_ready',
      etaMinutes: 5,
    });
  });

  it("shows the rider's last position while the trip is live", async () => {
    const o = await place(c, s, productId);
    await post(s, o.id, 'accept', { version: o.version }).expect(200);
    const none = await get<OrderRiderLocation>(s, `/orders/${o.id}/rider-location`);
    expect(none.body.location).toBeNull();

    const r = await fx.rider();
    await db().$transaction((tx) =>
      assignRider(tx, { orderId: o.id, riderId: r.riderId, actor: 'system' }),
    );
    await ctx.app.redis.hset(LocationKeys.last(r.riderId), {
      lat: '8.95',
      lng: '125.54',
      heading: '90',
      at: String(Date.now()),
    });
    const seen = await get<OrderRiderLocation>(s, `/orders/${o.id}/rider-location`);
    expect(seen.body.location).toMatchObject({ lat: 8.95, lng: 125.54, heading: 90 });
  });

  it('keeps all of it from staff without orders.manage', async () => {
    const o = await place(c, s, productId);
    for (const path of [`/orders/${o.id}/timeline`, `/orders/${o.id}/rider-location`]) {
      expect((await get(s, path, s.kitchen)).status).toBe(403);
    }
    expect((await post(s, o.id, 'ready', { version: o.version }, s.kitchen)).status).toBe(403);
    const other = await fx.store();
    expect((await get(other, `/orders/${o.id}/timeline`)).status).toBe(404);
  });
});

describe('order CSV', () => {
  it('writes the filtered orders, with Manila times and safe cells', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    await db().user.update({ where: { id: c.userId }, data: { firstName: '=HYPERLINK("x")' } });
    const productId = (await fx.product(s.merchantId)).id;
    const o = await place(c, s, productId);
    const longAgo = new Date(Date.now() - 60 * 86_400_000);
    await fx.pastOrder(s.merchantId, c.userId, { placedAt: longAgo, createdAt: longAgo });

    const res = await get<unknown>(s, '/orders/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text
      .replace(/^\ufeff/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'code,placed_at,status,type,payment_method,payment_status,customer,items,subtotal,discount,delivery_fee,total,commission,store_net',
    );
    // Last 30 days only: the old order is left out.
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(
      new RegExp(`^${o.code},\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2},placed,regular,cod,pending,`),
    );
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")",2,`);

    const placedOnly = await get<unknown>(s, '/orders/export?status=delivered');
    expect(placedOnly.text.trim().split('\r\n')).toHaveLength(1);
    const tooLong = await get<unknown>(
      s,
      '/orders/export?from=2025-01-01T00:00:00Z&to=2026-12-01T00:00:00Z',
    );
    expect(tooLong.status).toBe(400);
    expect((await get(s, '/orders/export', s.kitchen)).status).toBe(403);
  });
});

describe('customers', () => {
  it('lists who ordered here with counts, spend, follow and block state', async () => {
    const s = await fx.store();
    const regular = await fx.customer();
    const once = await fx.customer();
    await db().user.update({
      where: { id: regular.userId },
      data: { firstName: 'Ana', lastName: 'reyes' },
    });
    const hourAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
    await fx.pastOrder(s.merchantId, regular.userId, { placedAt: hourAgo(5) });
    await fx.pastOrder(s.merchantId, regular.userId, { placedAt: hourAgo(4) });
    await fx.pastOrder(s.merchantId, regular.userId, {
      status: 'cancelled',
      placedAt: hourAgo(3),
    });
    await fx.pastOrder(s.merchantId, once.userId, { placedAt: hourAgo(1) });
    await fx.pastOrder(s.merchantId, once.userId, { status: 'pending_payment', placedAt: null });
    await db().follower.create({ data: { userId: regular.userId, merchantId: s.merchantId } });
    await api()
      .put(`${s.base}/customer-blocks`)
      .set(bearer(s.owner))
      .send({ userId: once.userId, reason: 'Fake orders' })
      .expect(200);

    const all = await get<CursorPage<StoreCustomer>>(s, '/customers');
    expect(all.status).toBe(200);
    expect(all.body.items).toEqual([
      expect.objectContaining({
        userId: once.userId,
        orderCount: 1,
        totalSpendCentavos: 10_000,
        isFollower: false,
        blocked: expect.objectContaining({ reason: 'Fake orders' }),
      }),
      expect.objectContaining({
        userId: regular.userId,
        name: 'Ana R.',
        orderCount: 3,
        totalSpendCentavos: 20_000,
        isFollower: true,
        blocked: null,
      }),
    ]);

    const page1 = await get<CursorPage<StoreCustomer>>(s, '/customers?limit=1');
    expect(page1.body.items.map((x) => x.userId)).toEqual([once.userId]);
    const page2 = await get<CursorPage<StoreCustomer>>(
      s,
      `/customers?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor ?? '')}`,
    );
    expect(page2.body.items.map((x) => x.userId)).toEqual([regular.userId]);
    expect(page2.body.nextCursor).toBeNull();

    const followers = await get<CursorPage<StoreCustomer>>(s, '/customers?filter=followers');
    expect(followers.body.items.map((x) => x.userId)).toEqual([regular.userId]);
    const blocked = await get<CursorPage<StoreCustomer>>(s, '/customers?filter=blocked');
    expect(blocked.body.items.map((x) => x.userId)).toEqual([once.userId]);

    expect((await get(s, '/customers?cursor=nope')).status).toBe(400);
    // Kitchen staff have no analytics.view.
    expect((await get(s, '/customers', s.kitchen)).status).toBe(403);
    // Another store sees none of them.
    const other = await fx.store();
    expect((await get<CursorPage<StoreCustomer>>(other, '/customers')).body.items).toEqual([]);
  });
});

describe('reviews for the store', () => {
  it('gives a weekly trend and marks reviews the team reported', async () => {
    const s = await fx.store();
    const review = async (rating: number, daysAgo: number, hidden = false) => {
      const c = await fx.customer();
      const o = await fx.pastOrder(s.merchantId, c.userId);
      return db().review.create({
        data: {
          orderId: o.id,
          authorId: c.userId,
          target: 'merchant',
          merchantId: s.merchantId,
          rating,
          isHidden: hidden,
          createdAt: new Date(Date.now() - daysAgo * 86_400_000),
        },
      });
    };
    const recent = await review(5, 0);
    await review(3, 0);
    await review(1, 0, true);
    await review(4, 21);

    const trend = await get<RatingTrend>(s, '/reviews/trend?weeks=4');
    expect(trend.status).toBe(200);
    expect(trend.body.weeks).toHaveLength(4);
    const thisWeek = trend.body.weeks.at(-1);
    expect(thisWeek).toMatchObject({ count: 2, average: 4 });
    expect(trend.body.weeks.reduce((n, w) => n + w.count, 0)).toBe(3);
    expect(trend.body.weeks.filter((w) => w.count === 0).every((w) => w.average === null)).toBe(
      true,
    );
    for (const w of trend.body.weeks) {
      expect(new Date(`${w.weekStart}T00:00:00+08:00`).getUTCDay()).toBe(0);
    }

    await api()
      .post(`/v1/reviews/${recent.id}/flag`)
      .set(bearer(s.owner))
      .send({ reason: 'fake' })
      .expect(204);
    const list = await get<CursorPage<MerchantReview>>(s, '/reviews');
    const flagged = list.body.items.filter((r) => r.flagged).map((r) => r.id);
    expect(flagged).toEqual([recent.id]);
  });
});
