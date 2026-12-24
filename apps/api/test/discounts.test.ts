import { randomUUID } from 'node:crypto';
import type { Cart, Discount, Order, ProductCard, PublicProduct } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discountTick } from '../src/modules/discounts/service.js';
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

const create = (s: Store, over: object = {}, token = s.owner) =>
  api()
    .post(`${s.base}/discounts`)
    .set(bearer(token))
    .send({
      name: 'Payday treat',
      scope: 'store',
      percentBps: 1_000,
      startsAt: at(-1),
      endsAt: at(1),
      ...over,
    });
async function discount(s: Store, over: object = {}) {
  return (await create(s, over).expect(201)).body as Discount;
}
const patch = (s: Store, id: string, body: object) =>
  api().patch(`${s.base}/discounts/${id}`).set(bearer(s.owner)).send(body);
const end = (s: Store, id: string) =>
  api().post(`${s.base}/discounts/${id}/end`).set(bearer(s.owner));
async function list(s: Store, query: object = {}) {
  const res = await api().get(`${s.base}/discounts`).query(query).set(bearer(s.owner)).expect(200);
  return (res.body as { items: Discount[] }).items;
}
async function addToCart(token: string, s: Store, item: object): Promise<Cart> {
  const res = await api()
    .post('/v1/carts/items')
    .set(bearer(token))
    .send({ merchantId: s.merchantId, quantity: 1, ...item })
    .expect(200);
  return res.body as Cart;
}
const place = (c: Customer, cartId: string) =>
  api()
    .post('/v1/orders')
    .set(bearer(c.token))
    .set('Idempotency-Key', randomUUID())
    .send({ cartId, addressId: c.addressId, paymentMethod: 'cod' });

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
});
afterAll(async () => ctx.close());

describe('store discounts', () => {
  it('a store-wide percentage lowers menu, cart and order prices and counts its sales', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 12_000 });
    const d = await discount(s);
    expect(d).toMatchObject({ status: 'live', scope: 'store', productIds: [], percentBps: 1_000 });

    const detail = await api().get(`/v1/stores/${s.merchantId}/products/${p.id}`).expect(200);
    expect(detail.body as PublicProduct).toMatchObject({
      salePriceCentavos: 10_800,
      flashSale: null,
      storeDiscount: { id: d.id, percentBps: 1_000, amountCentavos: null },
    });
    const menu = await api().get(`/v1/stores/${s.merchantId}/products`).expect(200);
    const card = (menu.body as { items: ProductCard[] }).items.find((i) => i.id === p.id);
    expect(card).toMatchObject({ salePriceCentavos: 10_800, storeDiscount: { id: d.id } });

    const c = await fx.customer();
    const cart = await addToCart(c.token, s, { productId: p.id, quantity: 3 });
    expect(cart.items[0]).toMatchObject({
      unitPriceCentavos: 10_800,
      originalUnitPriceCentavos: 12_000,
    });
    const o = (await place(c, cart.id).expect(201)).body as Order;
    const row = must(
      await db().order.findUnique({ where: { id: o.id }, include: { items: true } }),
    );
    expect(row.items[0]).toMatchObject({ discountId: d.id, flashSaleEventId: null });
    expect(row.discountCentavos).toBe(0n);

    expect((await list(s))[0]).toMatchObject({
      id: d.id,
      stats: { orders: 1, units: 3, savedCentavos: 3_600 },
    });
  });

  it('a fixed amount on chosen items never takes more than 90% off', async () => {
    const s = await fx.store();
    const cheap = await fx.product(s.merchantId, { price: 3_000 });
    const dear = await fx.product(s.merchantId, { price: 20_000 });
    const other = await fx.product(s.merchantId, { price: 5_000 });
    await discount(s, {
      scope: 'products',
      productIds: [cheap.id, dear.id],
      percentBps: null,
      amountCentavos: 5_000,
    });
    const c = await fx.customer();
    const price = async (productId: string) =>
      (await addToCart(c.token, s, { productId })).items.find((i) => i.productId === productId)
        ?.unitPriceCentavos;
    expect(await price(dear.id)).toBe(15_000);
    expect(await price(cheap.id)).toBe(300);
    expect(await price(other.id)).toBe(5_000);
  });

  it('never stacks with a flash sale: the lower price wins, a tie goes to the sale', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const sale = await api()
      .post(`${s.base}/flash-sales`)
      .set(bearer(s.owner))
      .send({
        name: 'Flash',
        startsAt: at(-1),
        endsAt: at(1),
        productIds: [p.id],
        discountBps: 2_000,
      })
      .expect(201);
    const c = await fx.customer();
    const line = async () => (await addToCart(c.token, s, { productId: p.id })).items[0];

    const small = await discount(s, { percentBps: 1_500 });
    expect((await line())?.unitPriceCentavos).toBe(8_000);
    const tie = await discount(s, { percentBps: 2_000 });
    const detail = async () =>
      (await api().get(`/v1/stores/${s.merchantId}/products/${p.id}`).expect(200))
        .body as PublicProduct;
    expect(await detail()).toMatchObject({
      salePriceCentavos: 8_000,
      flashSale: { id: (sale.body as { id: string }).id },
      storeDiscount: null,
    });
    const big = await discount(s, { scope: 'products', productIds: [p.id], percentBps: 3_000 });
    expect((await line())?.unitPriceCentavos).toBe(7_000);
    expect(await detail()).toMatchObject({ flashSale: null, storeDiscount: { id: big.id } });
    for (const d of [small, tie]) await end(s, d.id).expect(200);
  });

  it('follows its schedule: edits before the start, only name and end once live', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const c = await fx.customer();
    const price = async () =>
      (await addToCart(c.token, s, { productId: p.id })).items[0]?.unitPriceCentavos;

    const later = await discount(s, { startsAt: at(2), endsAt: at(4) });
    expect(later.status).toBe('scheduled');
    expect(await price()).toBe(10_000);
    const edited = (await patch(s, later.id, { amountCentavos: 1_500 }).expect(200))
      .body as Discount;
    expect(edited).toMatchObject({ percentBps: null, amountCentavos: 1_500 });
    await patch(s, later.id, { scope: 'products' }).expect(400);
    expect(((await end(s, later.id).expect(200)).body as Discount).status).toBe('cancelled');

    const live = await discount(s);
    await patch(s, live.id, { percentBps: 2_000 }).expect(409);
    await patch(s, live.id, { endsAt: at(-0.5) }).expect(400);
    const renamed = (await patch(s, live.id, { name: 'Longer treat', endsAt: at(5) }).expect(200))
      .body as Discount;
    expect(renamed).toMatchObject({ name: 'Longer treat', status: 'live' });
    expect(await price()).toBe(9_000);
    expect(((await end(s, live.id).expect(200)).body as Discount).status).toBe('ended');
    await end(s, live.id).expect(409);
    expect(await price()).toBe(10_000);

    expect((await list(s, { status: 'cancelled' })).map((d) => d.id)).toEqual([later.id]);
    expect((await list(s, { status: 'ended' })).map((d) => d.id)).toEqual([live.id]);
  });

  it('the clock beats the worker, and the worker catches up', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const d = await discount(s);
    await db().discount.update({
      where: { id: d.id },
      data: { startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() - HOUR) },
    });
    const c = await fx.customer();
    expect((await addToCart(c.token, s, { productId: p.id })).items[0]?.unitPriceCentavos).toBe(
      10_000,
    );
    expect((await list(s))[0]?.status).toBe('ended');
    await discountTick(db());
    expect((await db().discount.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('ended');
  });

  it('checks who asks and what they send', async () => {
    const s = await fx.store();
    const other = await fx.store();
    const foreign = await fx.product(other.merchantId);
    const mine = await fx.product(s.merchantId);
    await create(s, {}, s.kitchen).expect(403);
    await create(other, {}, s.owner).expect(403);
    await create(s, { scope: 'products', productIds: [mine.id, foreign.id] }).expect(400);
    await create(s, { scope: 'products' }).expect(400);
    await create(s, { productIds: [mine.id] }).expect(400);
    await create(s, { amountCentavos: 500 }).expect(400);
    await create(s, { percentBps: 9_500 }).expect(400);
    await create(s, { startsAt: at(-3), endsAt: at(-2) }).expect(400);
    const d = await discount(s, { scope: 'products', productIds: [mine.id] });
    expect(d.products).toEqual([{ id: mine.id, name: mine.name }]);
    await patch(other, d.id, { name: 'Nope nope' }).expect(404);
    expect(await list(other)).toEqual([]);
  });
});
