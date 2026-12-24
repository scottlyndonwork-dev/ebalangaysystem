import { randomUUID } from 'node:crypto';
import type { Cart, CustomerVoucher, MerchantVoucher, Order, Voucher } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Customer = Awaited<ReturnType<typeof fx.customer>>;
type Store = Awaited<ReturnType<typeof fx.store>>;

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const code = () => `T${randomUUID().replace(/-/g, '').slice(0, 9).toUpperCase()}`;
const body = (over: object = {}) => ({
  code: code(),
  title: '20 off',
  discountType: 'fixed',
  amountCentavos: 2_000,
  startsAt: at(-1),
  endsAt: at(7),
  ...over,
});
let admin = '';
const asAdmin = (method: 'get' | 'post' | 'patch', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.21').set(bearer(admin));

async function create(s: Store, over: object = {}): Promise<Voucher> {
  const res = await api()
    .post(`${s.base}/vouchers`)
    .set(bearer(s.owner))
    .send(body(over))
    .expect(201);
  return res.body as Voucher;
}
async function cartWith(c: Customer, s: Store, voucher: string): Promise<Cart> {
  const p = await fx.product(s.merchantId);
  const cart = await api()
    .post('/v1/carts/items')
    .set(bearer(c.token))
    .send({ merchantId: s.merchantId, productId: p.id, quantity: 1 })
    .expect(200);
  const res = await api()
    .put(`/v1/carts/${(cart.body as Cart).id}/voucher`)
    .set(bearer(c.token))
    .send({ code: voucher })
    .expect(200);
  return res.body as Cart;
}
const place = (c: Customer, cartId: string) =>
  api()
    .post('/v1/orders')
    .set(bearer(c.token))
    .set('Idempotency-Key', randomUUID())
    .send({ cartId, addressId: c.addressId, paymentMethod: 'cod' });
const warnings = (c: Cart) => c.warnings.map((w) => w.code);

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
});
afterAll(async () => ctx.close());

describe('store vouchers', () => {
  it('are paid by the store and work at that store only', async () => {
    const [s, other] = [await fx.store(), await fx.store()];
    const v = await create(s);
    expect(v).toMatchObject({
      funding: 'merchant',
      merchantId: s.merchantId,
      segment: 'everyone',
    });

    const c = await fx.customer();
    expect(warnings(await cartWith(c, other, v.code))).toContain('VOUCHER_WRONG_MERCHANT');
    const cart = await cartWith(c, s, v.code);
    expect(cart.pricing.discountCentavos).toBe(2_000);
    const o = (await place(c, cart.id).expect(201)).body as Order;
    const row = must(await db().order.findUnique({ where: { id: o.id } }));
    expect(row.merchantNetCentavos).toBe(row.subtotalCentavos - 2_000n - row.commissionCentavos);

    // Uses show on the store's list; a cancelled order gives its use back.
    const listed = async () => {
      const res = await api().get(`${s.base}/vouchers`).set(bearer(s.owner)).expect(200);
      return must((res.body as { items: MerchantVoucher[] }).items[0]);
    };
    expect((await listed()).stats).toEqual({
      orders: 1,
      customers: 1,
      discountCentavos: 2_000,
      salesCentavos: Number(row.subtotalCentavos),
    });
    await api()
      .post(`/v1/orders/${o.id}/cancel`)
      .set(bearer(c.token))
      .send({ reason: 'Changed my mind', version: o.version })
      .expect(200);
    expect((await listed()).stats).toMatchObject({ orders: 0, discountCentavos: 0 });
  });

  it('need promos.manage, stay inside the store, and refuse a taken code', async () => {
    const [s, other] = [await fx.store(), await fx.store()];
    const v = await create(s);
    await api().post(`${s.base}/vouchers`).set(bearer(s.kitchen)).send(body()).expect(403);
    await api()
      .post(`${other.base}/vouchers`)
      .set(bearer(other.owner))
      .send(body({ code: v.code }))
      .expect(409);
    await api()
      .patch(`${other.base}/vouchers/${v.id}`)
      .set(bearer(other.owner))
      .send({ isActive: false })
      .expect(404);
    const list = await api().get(`${other.base}/vouchers`).set(bearer(other.owner)).expect(200);
    expect((list.body as { items: Voucher[] }).items).toEqual([]);
  });

  it('can be stopped, and never limited below what was used', async () => {
    const s = await fx.store();
    const v = await create(s, { usageLimit: 10 });
    await db().voucher.update({ where: { id: v.id }, data: { usedCount: 3 } });
    const patch = (b: object) =>
      api().patch(`${s.base}/vouchers/${v.id}`).set(bearer(s.owner)).send(b);
    await patch({ usageLimit: 2 }).expect(400);
    await patch({}).expect(400);
    await patch({ isActive: false }).expect(200);
    const c = await fx.customer();
    expect(warnings(await cartWith(c, s, v.code))).toContain('VOUCHER_INACTIVE');
  });

  it.each([
    ['ends before it starts', { startsAt: at(2), endsAt: at(1) }],
    ['already over', { startsAt: at(-2), endsAt: at(-1) }],
    ['a zero discount', { amountCentavos: 0 }],
    ['a code with spaces', { code: 'A B C' }],
  ])('refuses %s', async (_n, over) => {
    const s = await fx.store();
    await api().post(`${s.base}/vouchers`).set(bearer(s.owner)).send(body(over)).expect(400);
  });
});

describe('customer groups', () => {
  it('counts orders at the store that made the voucher', async () => {
    const [s, other] = [await fx.store(), await fx.store()];
    const c = await fx.customer();
    const fresh = await create(s, { segment: 'new_customers' });
    const lapsed = await create(s, { segment: 'lapsed' });
    const loyal = await create(s, { segment: 'loyal' });
    const followers = await create(s, { segment: 'followers' });
    const check = async (v: Voucher) => warnings(await cartWith(c, s, v.code));

    await fx.pastOrder(other.merchantId, c.userId);
    expect(await check(fresh)).toEqual([]);
    expect(await check(lapsed)).toContain('VOUCHER_NOT_ELIGIBLE');
    expect(await check(followers)).toContain('VOUCHER_NOT_ELIGIBLE');

    await fx.pastOrder(s.merchantId, c.userId, { deliveredAt: new Date(at(-40)) });
    expect(await check(fresh)).toContain('VOUCHER_NEW_USERS_ONLY');
    expect(await check(lapsed)).toEqual([]);
    expect(await check(loyal)).toContain('VOUCHER_NOT_ELIGIBLE');

    for (let i = 0; i < 4; i++) await fx.pastOrder(s.merchantId, c.userId);
    expect(await check(lapsed)).toContain('VOUCHER_NOT_ELIGIBLE');
    expect(await check(loyal)).toEqual([]);

    await api().put(`/v1/stores/${s.merchantId}/follow`).set(bearer(c.token)).expect(200);
    expect(await check(followers)).toEqual([]);
  });
});

describe('limits', () => {
  it('one use per customer holds when two carts check out at once', async () => {
    const [a, b] = [await fx.store(), await fx.store()];
    const res = await asAdmin('post', '/vouchers').send(body()).expect(201);
    const v = res.body as Voucher;
    expect(v).toMatchObject({ funding: 'platform', merchantId: null });
    const c = await fx.customer();
    const carts = [await cartWith(c, a, v.code), await cartWith(c, b, v.code)];
    const done = await Promise.all(carts.map((x) => place(c, x.id)));
    expect(done.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(await db().voucherRedemption.count({ where: { voucherId: v.id } })).toBe(1);
    expect(must(await db().voucher.findUnique({ where: { id: v.id } })).usedCount).toBe(1);
  });
});

describe('customer list and admin', () => {
  it('lists public vouchers and says which the customer can use', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    const open = await create(s, { isPublic: true });
    const followers = await create(s, { isPublic: true, segment: 'followers' });
    const hidden = await create(s);
    const later = await create(s, { isPublic: true, startsAt: at(1) });
    const usedUp = await create(s, { isPublic: true, usageLimit: 1 });
    await db().voucher.update({ where: { id: usedUp.id }, data: { usedCount: 1 } });

    const list = async (q: string) => {
      const res = await api().get(`/v1/vouchers?limit=100${q}`).set(bearer(c.token)).expect(200);
      return (res.body as { items: CustomerVoucher[] }).items;
    };
    const by = new Map(
      (await list(`&merchantId=${s.merchantId}`)).map((i) => [i.voucher.id, i] as const),
    );
    expect(by.get(open.id)).toMatchObject({ eligible: true, reason: null });
    expect(by.get(followers.id)).toMatchObject({
      eligible: false,
      reason: 'VOUCHER_NOT_ELIGIBLE',
    });
    for (const v of [hidden, later, usedUp]) expect(by.has(v.id)).toBe(false);
    expect((await list('')).some((i) => i.voucher.merchantId !== null)).toBe(false);
  });

  it('admins can stop any voucher; stores cannot change platform ones', async () => {
    const s = await fx.store();
    const v = await create(s);
    await asAdmin('patch', `/vouchers/${v.id}`).send({ isActive: false }).expect(200);
    const res = await asAdmin('post', '/vouchers')
      .send(body({ merchantId: s.merchantId }))
      .expect(201);
    await api()
      .patch(`${s.base}/vouchers/${(res.body as Voucher).id}`)
      .set(bearer(s.owner))
      .send({ isActive: false })
      .expect(404);
    await asAdmin('post', '/vouchers')
      .send(body({ segment: 'followers' }))
      .expect(400);
    expect(
      await db().auditLog.count({ where: { targetId: v.id, action: { startsWith: 'voucher.' } } }),
    ).toBe(2);
  });
});
