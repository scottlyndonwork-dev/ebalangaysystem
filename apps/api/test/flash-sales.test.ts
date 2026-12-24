import { randomUUID } from 'node:crypto';
import type {
  Cart,
  FlashSale,
  MerchantFlashSale,
  Order,
  ProductCard,
  ProductHit,
  PublicProduct,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { flashSaleTick } from '../src/modules/flash-sales/service.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Customer = Awaited<ReturnType<typeof fx.customer>>;
type Store = Awaited<ReturnType<typeof fx.store>>;

const HOUR = 3_600_000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
let admin = '';
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.22').set(bearer(admin));

/** The store's own sale, live by default. */
async function ownSale(s: Store, productIds: string[], over: object = {}) {
  const res = await api()
    .post(`${s.base}/flash-sales`)
    .set(bearer(s.owner))
    .send({
      name: 'Merienda sale',
      startsAt: at(-1),
      endsAt: at(1),
      productIds,
      discountBps: 2_000,
      ...over,
    })
    .expect(201);
  return res.body as MerchantFlashSale;
}
async function platformSale(over: object = {}) {
  const res = await asAdmin('post', '/flash-sales')
    .send({ name: 'Payday sale', startsAt: at(1), endsAt: at(3), minDiscountBps: 1_500, ...over })
    .expect(201);
  return res.body as FlashSale;
}
const join = (s: Store, saleId: string, productIds: string[], discountBps = 2_000) =>
  api()
    .put(`${s.base}/flash-sales/${saleId}/items`)
    .set(bearer(s.owner))
    .send({ productIds, discountBps });
async function addToCart(token: string, s: Store, item: object): Promise<Cart> {
  const res = await api()
    .post('/v1/carts/items')
    .set(bearer(token))
    .send({ merchantId: s.merchantId, quantity: 1, ...item })
    .expect(200);
  return res.body as Cart;
}
const place = (c: Customer, cartId: string, over: object = {}) =>
  api()
    .post('/v1/orders')
    .set(bearer(c.token))
    .set('Idempotency-Key', randomUUID())
    .send({ cartId, addressId: c.addressId, paymentMethod: 'cod', ...over });

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
});
afterAll(async () => ctx.close());

describe("a store's own sale", () => {
  it('lowers the price on the menu, in the cart and on the order; the store pays', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, {
      price: 9_999,
      modifiers: { min: 0, max: 1, options: [{ name: 'Rice', delta: 1_500 }] },
    });
    const other = await fx.product(s.merchantId, { price: 5_000 });
    const sale = await ownSale(s, [p.id]);
    expect(sale).toMatchObject({ status: 'live', merchantId: s.merchantId });

    // 9,999 less 20% (2,000 rounded) = 7,999.
    const detail = await api().get(`/v1/stores/${s.merchantId}/products/${p.id}`).expect(200);
    expect(detail.body as PublicProduct).toMatchObject({
      basePriceCentavos: 9_999,
      salePriceCentavos: 7_999,
      flashSale: { id: sale.id, discountBps: 2_000 },
    });
    const menu = await api().get(`/v1/stores/${s.merchantId}/products`).expect(200);
    const card = (menu.body as { items: ProductCard[] }).items.find((i) => i.id === other.id);
    expect(card).toMatchObject({ salePriceCentavos: null, flashSale: null });

    const c = await fx.customer();
    const option = must(p.modifierGroups[0]?.modifiers[0]).id;
    const cart = await addToCart(c.token, s, {
      productId: p.id,
      quantity: 2,
      modifierOptionIds: [option],
    });
    expect(cart.items[0]).toMatchObject({
      unitPriceCentavos: 9_499,
      originalUnitPriceCentavos: 11_499,
      lineTotalCentavos: 18_998,
    });
    const o = (await place(c, cart.id).expect(201)).body as Order;
    expect(o.items[0]).toMatchObject({
      unitPriceCentavos: 9_499,
      originalUnitPriceCentavos: 11_499,
    });
    const row = must(
      await db().order.findUnique({ where: { id: o.id }, include: { items: true } }),
    );
    expect(row.items[0]?.flashSaleEventId).toBe(sale.id);
    expect(row.subtotalCentavos).toBe(18_998n);
    expect(row.discountCentavos).toBe(0n);
    expect(row.merchantNetCentavos).toBe(row.subtotalCentavos - row.commissionCentavos);

    // The store sees its items by name and what customers saved: 2 x (11,499 - 9,499).
    const list = await api()
      .get(`${s.base}/flash-sales?scope=own`)
      .set(bearer(s.owner))
      .expect(200);
    expect((list.body as { items: MerchantFlashSale[] }).items[0]).toMatchObject({
      id: sale.id,
      items: { products: [{ id: p.id, name: p.name }] },
      stats: { orders: 1, units: 2, savedCentavos: 4_000 },
    });
  });

  it('stops counting once ended, or when the clock runs out before the worker notices', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const c = await fx.customer();
    const price = async () => (await addToCart(c.token, s, { productId: p.id })).items[0];

    const sale = await ownSale(s, [p.id]);
    expect((await price())?.unitPriceCentavos).toBe(8_000);
    const end = () => api().post(`${s.base}/flash-sales/${sale.id}/end`).set(bearer(s.owner));
    expect(((await end().expect(200)).body as FlashSale).status).toBe('ended');
    await end().expect(409);
    expect(await price()).toMatchObject({
      unitPriceCentavos: 10_000,
      originalUnitPriceCentavos: null,
    });

    const second = await ownSale(s, [p.id]);
    await db().flashSaleEvent.update({
      where: { id: second.id },
      data: { endsAt: new Date(Date.now() - 1_000) },
    });
    expect((await price())?.unitPriceCentavos).toBe(10_000);
    await flashSaleTick(db());
    const row = await db().flashSaleEvent.findUnique({ where: { id: second.id } });
    expect(row?.status).toBe('ended');
  });

  it('counts when the order is made, not when a scheduled order is due', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    await ownSale(s, [p.id]);
    const c = await fx.customer();
    const cart = await addToCart(c.token, s, { productId: p.id });
    const o = (await place(c, cart.id, { scheduledFor: at(5) }).expect(201)).body as Order;
    expect(o.pricing.subtotalCentavos).toBe(8_000);
  });

  it('uses the best of two sales, and never adds to a wholesale price', async () => {
    const s = await fx.store({ businessType: 'supplier' });
    const p = await fx.product(s.merchantId, {
      price: 10_000,
      wholesale: [
        { minQty: 5, price: 9_000 },
        { minQty: 50, price: 5_000 },
      ],
    });
    await ownSale(s, [p.id], { discountBps: 1_000 });
    await ownSale(s, [p.id], { discountBps: 3_000 });
    const buyer = (await fx.store({ verified: true })).ownerAsBuyer;
    const small = await addToCart(buyer, s, { productId: p.id, quantity: 5 });
    expect(small.items[0]?.unitPriceCentavos).toBe(7_000);
    const big = await addToCart(buyer, s, { productId: p.id, quantity: 45 });
    expect(big.items[0]).toMatchObject({
      unitPriceCentavos: 5_000,
      originalUnitPriceCentavos: null,
    });
  });

  it("checks permission, the store's own items and the discount", async () => {
    const [s, other] = [await fx.store(), await fx.store()];
    const p = await fx.product(s.merchantId);
    const foreign = await fx.product(other.merchantId);
    const post = (token: string, over: object) =>
      api()
        .post(`${s.base}/flash-sales`)
        .set(bearer(token))
        .send({
          name: 'Sale',
          startsAt: at(1),
          endsAt: at(2),
          productIds: [p.id],
          discountBps: 2_000,
          ...over,
        });
    await post(s.kitchen, {}).expect(403);
    await post(s.owner, { productIds: [p.id, foreign.id] }).expect(400);
    await post(s.owner, { discountBps: 9_500 }).expect(400);
    await post(s.owner, { startsAt: at(-3), endsAt: at(-2) }).expect(400);
    const sale = (await post(s.owner, {}).expect(201)).body as FlashSale;
    expect(sale.status).toBe('scheduled');
    await join(other, sale.id, [foreign.id]).expect(404);
    await api()
      .post(`${other.base}/flash-sales/${sale.id}/end`)
      .set(bearer(other.owner))
      .expect(404);
  });
});

describe('a platform sale', () => {
  it('lets stores join until the deadline, with at least the minimum discount', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const sale = await platformSale();
    await join(s, sale.id, [p.id], 1_000).expect(400);
    const joined = (await join(s, sale.id, [p.id]).expect(200)).body as MerchantFlashSale;
    expect(joined.items).toEqual({
      productIds: [p.id],
      discountBps: 2_000,
      products: [{ id: p.id, name: p.name }],
    });
    const stores = await asAdmin('get', `/flash-sales/${sale.id}/stores`).expect(200);
    expect((stores.body as { items: { merchantId: string }[] }).items).toMatchObject([
      { merchantId: s.merchantId },
    ]);

    // It starts.
    const c = await fx.customer();
    expect((await addToCart(c.token, s, { productId: p.id })).items[0]?.unitPriceCentavos).toBe(
      10_000,
    );
    await db().flashSaleEvent.update({
      where: { id: sale.id },
      data: { startsAt: new Date(Date.now() - HOUR) },
    });
    expect((await addToCart(c.token, s, { productId: p.id })).items[0]?.unitPriceCentavos).toBe(
      8_000,
    );
    await join(s, sale.id, [p.id], 3_000).expect(409);

    const live = await api().get('/v1/flash-sales?limit=100').expect(200);
    expect((live.body as { items: FlashSale[] }).items.some((x) => x.id === sale.id)).toBe(true);
    const near = `lat=${fx.center.lat}&lng=${fx.center.lng}`;
    const hits = await api().get(`/v1/flash-sales/${sale.id}/products?${near}`).expect(200);
    expect((hits.body as { items: ProductHit[] }).items).toMatchObject([
      { product: { id: p.id, salePriceCentavos: 8_000 }, store: { id: s.merchantId } },
    ]);

    // Leaving is always possible; ending it is not up to the store.
    await api().post(`${s.base}/flash-sales/${sale.id}/end`).set(bearer(s.owner)).expect(404);
    const left = await api()
      .delete(`${s.base}/flash-sales/${sale.id}/items`)
      .set(bearer(s.owner))
      .expect(200);
    expect((left.body as MerchantFlashSale).items).toBeNull();
    expect((await addToCart(c.token, s, { productId: p.id })).items[0]?.unitPriceCentavos).toBe(
      10_000,
    );
  });

  it('is cancelled by an admin, and needs time for stores to join', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId);
    await asAdmin('post', '/flash-sales')
      .send({ name: 'Too late', startsAt: at(-1), endsAt: at(3) })
      .expect(400);
    const sale = await platformSale();
    const res = await asAdmin('post', `/flash-sales/${sale.id}/stop`).expect(200);
    expect((res.body as FlashSale).status).toBe('cancelled');
    await join(s, sale.id, [p.id]).expect(409);
    await api()
      .get(`/v1/flash-sales/${sale.id}/products?lat=${fx.center.lat}&lng=${fx.center.lng}`)
      .expect(404);
  });
});
