/**
 * Phase 3B acceptance, from the merchant's change to what a customer gets. The 200-row import with
 * three bad rows is in catalog.test.ts, and the second browser tab in merchant-web's e2e tests.
 */
import type { AddressInfo } from 'node:net';
import {
  addManilaDays,
  type Cart,
  type CursorPage,
  manilaDateKey,
  manilaWallTimeToUtc,
  type ProductCard,
  type PublicCategory,
  type RoomAck,
  Rooms,
  SocketCommand,
  SocketEvent,
} from '@ebalangay/shared';
import { pino } from 'pino';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSocketEmitter, type SocketEmitter } from '../src/workers/emitter.js';
import { relayOutbox, type RelayDeps } from '../src/workers/outbox-relay.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, testEnv } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const api = () => request(ctx.app.server);
const fx = fixtures(() => ctx);

beforeAll(async () => {
  ctx = await buildTestApp({ realtime: true, env: { RATE_LIMIT_ENABLED: 'false' } });
  await ctx.app.listen({ host: '127.0.0.1', port: 0 });
  await fx.zone();
});
afterEach(() => {
  vi.useRealTimers();
});
afterAll(async () => {
  await ctx?.close();
});

describe('menu schedules in the customer API', () => {
  /** Tomorrow at this Manila time; only the clock is changed, timers keep running. */
  const at = (time: string) =>
    vi.useFakeTimers({
      toFake: ['Date'],
      now: manilaWallTimeToUtc(manilaDateKey(addManilaDays(new Date(), 1)), time),
    });

  it('a lunch window hides lunch items at 8 AM, from the menu to the cart', async () => {
    const s = await fx.store();
    const base = `/v1/merchants/${s.merchantId}`;
    const lunch = (
      await api().post(`${base}/categories`).set(bearer(s.owner)).send({ name: 'Lunch' })
    ).body as { id: string };
    const add = async (name: string, categoryId?: string) =>
      (
        await api()
          .post(`${base}/products`)
          .set(bearer(s.owner))
          .send({ name, basePriceCentavos: 9_000, categoryId })
          .expect(201)
      ).body as { id: string };
    const adobo = await add('Adobo', lunch.id);
    const kape = await add('Kape');

    const store = `/v1/stores/${s.merchantId}`;
    const menu = async () => ({
      products: (
        (await api().get(`${store}/products`).expect(200)).body as CursorPage<ProductCard>
      ).items
        .map((p) => p.name)
        .sort(),
      categories: (
        (await api().get(`${store}/categories`).expect(200)).body as CursorPage<PublicCategory>
      ).items.map((c) => c.name),
    });
    const whole = { products: ['Adobo', 'Kape'], categories: ['Lunch'] };
    // Read once before the change, so an old cached menu would show up below.
    expect(await menu()).toEqual(whole);

    await api()
      .put(`${base}/menu-schedules/window`)
      .set(bearer(s.owner))
      .send({
        window: {
          name: 'Lunch',
          days: [0, 1, 2, 3, 4, 5, 6],
          startTime: '10:00',
          endTime: '15:00',
          categoryIds: [lunch.id],
        },
      })
      .expect(200);

    const buyer = await fx.customer();
    // Sign-in lasts 15 minutes, so each moment needs its own.
    const token = () => bearer(fx.tokenFor(buyer.userId, ['customer'], 'customer'));
    const order = (productId: string) =>
      api()
        .post('/v1/carts/items')
        .set(token())
        .send({ merchantId: s.merchantId, productId, quantity: 1 });

    for (const time of ['08:00', '09:59', '15:00']) {
      at(time);
      expect(await menu(), time).toEqual({ products: ['Kape'], categories: [] });
      await api().get(`${store}/products/${adobo.id}`).expect(404);
      const refused = await order(adobo.id);
      expect(refused.status, time).toBe(400);
      expect(JSON.stringify(refused.body), time).toContain('NOT_ON_MENU');
      vi.useRealTimers();
    }
    for (const time of ['10:00', '14:59']) {
      at(time);
      expect(await menu(), time).toEqual(whole);
      await api().get(`${store}/products/${adobo.id}`).expect(200);
      vi.useRealTimers();
    }

    // Put in the cart at noon, then left there until 3 PM.
    at('12:00');
    await order(kape.id).expect(200);
    const cart = (await order(adobo.id).expect(200)).body as Cart;
    const canBuy = (c: Cart, id: string) =>
      must(c.items.find((i) => i.productId === id)).isAvailable;
    expect(canBuy(cart, adobo.id)).toBe(true);
    vi.useRealTimers();
    at('15:00');
    const late = (await api().get(`/v1/carts/${cart.id}`).set(token()).expect(200)).body as Cart;
    expect(canBuy(late, adobo.id)).toBe(false);
    expect(canBuy(late, kape.id)).toBe(true);
  });
});

describe('live updates to a customer looking at the store', () => {
  let emitter: SocketEmitter;
  let socket: Socket | undefined;

  beforeAll(async () => {
    emitter = createSocketEmitter(testEnv().REDIS_URL);
    await vi.waitFor(() => expect(emitter.ready()).toBe(true), 5_000);
    // Rows left by other test files are not for us.
    await ctx.app.db.outboxEvent.updateMany({
      where: { processedAt: null },
      data: { processedAt: new Date() },
    });
  });
  afterAll(async () => {
    socket?.disconnect();
    await emitter?.close();
  });

  const noQueue = { add: async () => null };
  const relay = () =>
    relayOutbox({
      db: ctx.app.db,
      emitter,
      notifications: noQueue as unknown as RelayDeps['notifications'],
      deadLetter: noQueue as unknown as RelayDeps['deadLetter'],
      log: pino({ level: 'silent' }),
    });

  it('selling out, a new price and a pause all reach them, and a refetch shows each one', async () => {
    const s = await fx.store();
    const base = `/v1/merchants/${s.merchantId}`;
    const p = await fx.product(s.merchantId, { name: 'Itlog', price: 900, stock: 5 });
    const buyer = await fx.customer();
    const { port } = ctx.app.server.address() as AddressInfo;
    const io = connect(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      auth: { token: buyer.token },
    });
    socket = io;
    await new Promise<void>((resolve, reject) => {
      io.once('connect', resolve);
      io.once('connect_error', reject);
    });
    const joined = (await io
      .timeout(2_000)
      .emitWithAck(SocketCommand.JOIN, { room: Rooms.store(s.merchantId) })) as RoomAck;
    expect(joined.ok).toBe(true);

    /** What the customer's app is sent because of `change`. */
    const heard = async (event: string, change: () => Promise<unknown>) => {
      const got = new Promise<{ id: string; version: number }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no ${event}`)), 5_000);
        io.once(event, (e: { id: string; version: number }) => {
          clearTimeout(timer);
          resolve(e);
        });
      });
      await Promise.all([got, change().then(relay)]);
      return got;
    };
    const card = async () =>
      must(
        (
          (await api().get(`/v1/stores/${s.merchantId}/products`).expect(200))
            .body as CursorPage<ProductCard>
        ).items[0],
      );

    const soldOut = await heard(SocketEvent.PRODUCT_UPDATED, async () =>
      api()
        .post(`${base}/products/${p.id}/stock`)
        .set(bearer(s.owner))
        .send({ mode: 'set', quantity: 0, reason: 'adjustment' })
        .expect(200),
    );
    expect(soldOut).toMatchObject({ id: p.id, data: { isSoldOut: true } });
    expect((await card()).isSoldOut).toBe(true);

    const repriced = await heard(SocketEvent.PRODUCT_UPDATED, async () => {
      const { version } = await ctx.app.db.product.findUniqueOrThrow({ where: { id: p.id } });
      return api()
        .patch(`${base}/products/${p.id}`)
        .set(bearer(s.owner))
        .send({ version, basePriceCentavos: 1_100 })
        .expect(200);
    });
    expect(repriced.id).toBe(p.id);
    expect(repriced.version).toBeGreaterThan(soldOut.version);
    expect((await card()).fromPriceCentavos).toBe(1_100);

    const paused = await heard(SocketEvent.STORE_UPDATED, async () =>
      api().post(`${base}/pause`).set(bearer(s.owner)).send({ minutes: 30 }).expect(200),
    );
    expect(paused).toMatchObject({ id: s.merchantId, data: { isOpen: false } });
  });
});
