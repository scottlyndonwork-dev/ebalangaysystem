import { randomUUID } from 'node:crypto';
import type { CheckoutQuote, CodTerms, CustomerTrust } from '@ebalangay/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recomputeTrustScores } from '../src/modules/trust/recompute.js';
import { dispatchKit, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
let zoneId = '';
const { api, db, legUrl, riderPost, dropoffOf, pickedUp } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);
type Customer = Awaited<ReturnType<typeof fx.customer>>;
type Store = Awaited<ReturnType<typeof fx.store>>;
type Product = Awaited<ReturnType<typeof fx.product>>;

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
let admin = '';
let photo = Buffer.alloc(0);
const asAdmin = (method: 'get' | 'post' | 'put' | 'patch', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.11').set(bearer(admin));
const trustOf = async (userId: string) =>
  (await asAdmin('get', `/customers/${userId}/trust`).expect(200)).body as CustomerTrust;

/** A cart of `quantity` items, its quote and the checkout request. */
async function checkout(c: Customer, s: Store, p: Product, quantity: number) {
  const cart = await api()
    .post('/v1/carts/items')
    .set(bearer(c.token))
    .send({ merchantId: s.merchantId, productId: p.id, quantity })
    .expect(200);
  const cartId = (cart.body as { id: string }).id;
  const quote = await api()
    .get(`/v1/carts/${cartId}/quote?addressId=${c.addressId}`)
    .set(bearer(c.token))
    .expect(200);
  const place = () =>
    api()
      .post('/v1/orders')
      .set(bearer(c.token))
      .set('Idempotency-Key', randomUUID())
      .send({ cartId, addressId: c.addressId, paymentMethod: 'cod' });
  return { cod: (quote.body as CheckoutQuote).cod, place };
}

const pastFailure = (s: Store, customerId: string, daysAgo: number, data: object = {}) =>
  fx.pastOrder(s.merchantId, customerId, {
    status: 'failed',
    failedAt: ago(daysAgo),
    failureReason: 'customer_unreachable',
    failurePay: 'paid',
    ...data,
  });

async function freshZone() {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
}

/** A real delivery that fails at the door of a customer with `before` earlier failures. */
async function failAtDoor(before: number, opts: { withPhoto?: boolean; reason?: string } = {}) {
  // A zone of its own, so riders from earlier deliveries don't take the offer.
  await freshZone();
  const j = await pickedUp();
  const o = must(await db().order.findUnique({ where: { id: j.orderId } }));
  const customerId = must(o.customerId);
  for (let i = 0; i < before; i++) await pastFailure(j.s, customerId, 10 + i);
  const req = riderPost(j.r, legUrl(j.job, dropoffOf(j.job, j.orderId), 'fail')).field(
    'reason',
    opts.reason ?? 'customer_refused',
  );
  if (opts.withPhoto !== false) void req.attach('photo', photo, 'door.jpg');
  await req.expect(200);
  return { customerId, orderId: j.orderId, s: j.s };
}

beforeAll(async () => {
  ctx = await buildTestApp();
  photo = await proofPhoto();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
});
afterAll(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
beforeEach(freshZone);

describe('cash limit by Trust Score', () => {
  it.each([
    [49, 100_000],
    [50, 300_000],
    [84, 300_000],
    [85, 500_000],
  ])('a score of %i allows up to %i centavos', async (score, limit) => {
    const s = await fx.store({ freeDelivery: true });
    const c = await fx.customer();
    await db().user.update({ where: { id: c.userId }, data: { trustScore: score } });
    // Fees come on top, so stay a little under, then go over with a second item.
    const p = await fx.product(s.merchantId, { price: limit - 20_000 });
    const ok = await checkout(c, s, p, 1);
    expect(ok.cod).toEqual({ available: true, limitCentavos: limit, reason: null });
    const over = await checkout(c, s, p, 1);
    expect(over.cod).toEqual({ available: false, limitCentavos: limit, reason: 'over_limit' });
    const res = await over.place().expect(422);
    expect(res.body).toMatchObject({ error: { code: 'COD_UNAVAILABLE', details: over.cod } });
    expect(await db().order.count({ where: { customerId: c.userId } })).toBe(0);
  });

  it('uses the admin override, which is audit-logged', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    const p = await fx.product(s.merchantId, { price: 400_000 });
    const set = (score: number | null) =>
      asAdmin('patch', `/customers/${c.userId}/trust-score`).send({ score, note: 'Regular' });
    const res = await set(90).expect(200);
    expect(res.body).toMatchObject({
      trustScore: 50,
      trustScoreOverride: 90,
      effectiveTrustScore: 90,
      codLimitCentavos: 500_000,
    });
    await (await checkout(c, s, p, 1)).place().expect(201);
    expect(await set(null).expect(200)).toMatchObject({ body: { codLimitCentavos: 300_000 } });
    const n = { action: 'customer.trust_score.override', targetId: c.userId };
    expect(await db().auditLog.count({ where: n })).toBe(2);
  });
});

describe('cash block after failed deliveries', () => {
  it('blocks on the third proven failure until an admin lifts it', async () => {
    const { customerId, s } = await failAtDoor(2);
    expect(await trustOf(customerId)).toMatchObject({ codLimitCentavos: 0, recentFailures: 3 });
    expect((await trustOf(customerId)).codBlockedAt).not.toBeNull();
    const push = { path: ['titleKey'], equals: 'notifications:codBlocked.title' };
    expect(await db().outboxEvent.count({ where: { aggregateId: customerId, push } })).toBe(1);
    const list = await asAdmin('get', '/customers/cod-blocked?limit=100').expect(200);
    expect((list.body as { items: CustomerTrust[] }).items.map((x) => x.userId)).toContain(
      customerId,
    );

    const address = must(await db().address.findFirst({ where: { userId: customerId } }));
    const c = {
      userId: customerId,
      addressId: address.id,
      token: fx.tokenFor(customerId, ['customer'], 'customer'),
    };
    const p = await fx.product(s.merchantId, { price: 10_000 });
    const blocked = await checkout(c, s, p, 1);
    expect(blocked.cod).toEqual<CodTerms>({
      available: false,
      limitCentavos: 0,
      reason: 'blocked',
    });
    await blocked.place().expect(422);

    const lift = () =>
      asAdmin('put', `/customers/${customerId}/cod-block`).send({ blocked: false, note: 'Talked' });
    const lifted = (await lift().expect(200)).body as CustomerTrust;
    expect(lifted).toMatchObject({ codBlockedAt: null, recentFailures: 0 });
    await lift().expect(200);
    const n = { action: 'customer.cod.unblock', targetId: customerId };
    expect(await db().auditLog.count({ where: n })).toBe(1);
    await blocked.place().expect(201);
  });

  it('does not count old, unproven or rider-fault failures', async () => {
    const two = await failAtDoor(1);
    expect((await trustOf(two.customerId)).codBlockedAt).toBeNull();

    const j = await failAtDoor(0);
    await pastFailure(j.s, j.customerId, 91);
    await pastFailure(j.s, j.customerId, 5, { failurePay: 'declined' });
    await pastFailure(j.s, j.customerId, 5, { failurePay: 'review' });
    await pastFailure(j.s, j.customerId, 5, { failureReason: 'item_damaged' });
    await pastFailure(j.s, j.customerId, 5, { failureReason: null });
    expect((await trustOf(j.customerId)).recentFailures).toBe(1);
  });

  it('waits for the admin when there is no photo', async () => {
    const decide = (orderId: string, payRider: boolean) =>
      asAdmin('post', `/failed-deliveries/${orderId}/decide`)
        .send({ payRider, payStore: true, note: 'Checked the call log' })
        .expect(200);

    const proven = await failAtDoor(2, { withPhoto: false });
    expect((await trustOf(proven.customerId)).codBlockedAt).toBeNull();
    await decide(proven.orderId, true);
    expect((await trustOf(proven.customerId)).codBlockedAt).not.toBeNull();

    // The store is paid but the rider isn't believed: not the customer's fault.
    const doubted = await failAtDoor(2, { withPhoto: false });
    await decide(doubted.orderId, false);
    expect(await trustOf(doubted.customerId)).toMatchObject({
      codBlockedAt: null,
      recentFailures: 2,
    });
  });

  it('is closed to everyone but admins', async () => {
    const c = await fx.customer();
    await api()
      .put(`/v1/admin/customers/${c.userId}/cod-block`)
      .set('x-forwarded-for', '10.8.8.11')
      .set(bearer(c.token))
      .send({ blocked: false, note: 'Please' })
      .expect(403);
    await asAdmin('get', `/customers/${randomUUID()}/trust`).expect(404);
  });
});

describe('nightly scores', () => {
  it('scores customers from their own orders and returns them to neutral later', async () => {
    const s = await fx.store();
    const good = await fx.customer();
    const bad = await fx.customer();
    const quiet = await fx.customer();
    await db().user.update({ where: { id: good.userId }, data: { createdAt: ago(200) } });
    for (let i = 0; i < 4; i++) await fx.pastOrder(s.merchantId, good.userId);
    await fx.pastOrder(s.merchantId, bad.userId);
    await pastFailure(s, bad.userId, 1);
    await pastFailure(s, bad.userId, 2);
    // The store's cancellation and a POS sale say nothing about the customer.
    await fx.pastOrder(s.merchantId, bad.userId, { status: 'cancelled', cancelledBy: 'merchant' });
    await fx.pastOrder(s.merchantId, quiet.userId, { type: 'pos' });

    await recomputeTrustScores({ db: db() });
    expect(await trustOf(good.userId)).toMatchObject({ trustScore: 100 });
    expect((await trustOf(good.userId)).trustScoreUpdatedAt).not.toBeNull();
    expect(await trustOf(bad.userId)).toMatchObject({
      trustScore: 47,
      codLimitCentavos: 100_000,
    });
    expect(await trustOf(quiet.userId)).toMatchObject({
      trustScore: 50,
      trustScoreUpdatedAt: null,
    });

    await recomputeTrustScores({ db: db() }, new Date(Date.now() + 200 * DAY));
    expect(await trustOf(good.userId)).toMatchObject({ trustScore: 50 });
  });

  it('scores stores on their own cancellations, missed orders and refunds', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    await db().merchant.update({
      where: { id: s.merchantId },
      data: { createdAt: ago(200), ratingAverage: 4, ratingCount: 12 },
    });
    const orders = [];
    for (let i = 0; i < 16; i++) orders.push(await fx.pastOrder(s.merchantId, c.userId));
    const cancelled = (data: object) =>
      fx.pastOrder(s.merchantId, c.userId, { status: 'cancelled', ...data });
    await cancelled({ cancelledBy: 'merchant' });
    await cancelled({ cancelledBy: 'merchant' });
    await cancelled({ cancelledBy: 'system', confirmedAt: null });
    await cancelled({ cancelledBy: 'system', confirmedAt: null });
    // Not the store's doing: no rider was found, and the customer changed their mind.
    await cancelled({ cancelledBy: 'system' });
    await cancelled({ cancelledBy: 'customer' });
    const refund = (orderId: string, fundedBy: string) =>
      db().refund.create({
        data: {
          orderId,
          amountCentavos: 100n,
          destination: 'wallet',
          fundedBy,
          reason: 'x',
          status: 'succeeded',
          idempotencyKey: randomUUID(),
        },
      });
    await refund(must(orders[0]).id, 'merchant');
    await refund(must(orders[1]).id, 'platform');

    await recomputeTrustScores({ db: db() });
    // 30 * 16/20 + 20 * (1 - 0.1 * 5) + 15 * (1 - (1/16) / 0.1) + 25 * 4/5 + 10 = 69.625
    const m = must(await db().merchant.findUnique({ where: { id: s.merchantId } }));
    expect(m.trustScore).toBe(70);
    expect(m.trustScoreUpdatedAt).not.toBeNull();
  });

  it('lets an admin override a store’s score, which speeds up its settlements', async () => {
    const s = await fx.store();
    const balance = async () =>
      (
        (await api().get(`${s.base}/balance`).set(bearer(s.owner)).expect(200)).body as {
          intervalHours: number;
        }
      ).intervalHours;
    const before = await balance();
    const res = await asAdmin('patch', `/merchants/${s.merchantId}/trust-score`)
      .send({ score: 90, note: 'Partner' })
      .expect(200);
    expect(res.body).toMatchObject({ trustScore: 50, effectiveTrustScore: 90 });
    expect(await balance()).toBeLessThan(before);
  });
});
