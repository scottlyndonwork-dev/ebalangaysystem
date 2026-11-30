import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import type { OrderStatus } from '../src/generated/prisma/client.js';
import { dispatchTick } from '../src/modules/dispatch/engine.js';
import { transitionOrder } from '../src/modules/orders/transitions.js';
import { bearer, type fixtures, must } from './fixtures.js';
import type { buildTestApp } from './helpers.js';

/** A small JPEG to attach as delivery proof. */
export const proofPhoto = () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#7a9' } })
    .jpeg()
    .toBuffer();

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
type Fx = ReturnType<typeof fixtures>;
export type KitRider = Awaited<ReturnType<Fx['rider']>>;
export type KitStore = Awaited<ReturnType<Fx['store']>>;

/** Dispatch test helpers bound to the test app, fixtures and the current test zone. */
export function dispatchKit(getCtx: () => Ctx, fx: Fx, zoneId: () => string) {
  const api = () => request(getCtx().app.server);
  const db = () => getCtx().app.db;

  const tick = (at = new Date()) =>
    dispatchTick({ db: db(), redis: getCtx().app.redis }, at, { zoneId: zoneId() });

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

  /** A COD order placed through the API (drop-off `customerNorthM` north), walked to `until`. */
  async function order(s: KitStore, until: OrderStatus = 'ready', customerNorthM = 1000) {
    const item = await fx.product(s.merchantId, { price: 10_000 });
    const c = await fx.customer(customerNorthM);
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
  async function riderAt(m: number, at = new Date()): Promise<KitRider> {
    const r = await fx.rider();
    await api()
      .post('/v1/rider/location')
      .set(bearer(r.token))
      .send({
        pings: [
          { ...north(m), heading: 0, speedMps: 0, accuracyM: 5, recordedAt: at.toISOString() },
        ],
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
    db().dispatchAttempt.findMany({
      where: { deliveryId },
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
    });
  const accept = (r: KitRider, offerId: string) =>
    api().post(`/v1/rider/offers/${offerId}/accept`).set(bearer(r.token));

  return { api, db, tick, north, move, order, riderAt, openOffer, deliveryOf, attempts, accept };
}
