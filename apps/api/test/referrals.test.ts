import { randomUUID } from 'node:crypto';
import type { AdminReferral, Referral, ReferralOverview } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { payReferrals } from '../src/modules/referrals/rewards.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Store = Awaited<ReturnType<typeof fx.store>>;

let admin = '';
let anyStore: Store;
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.23').set(bearer(admin));

// Fixture addresses and stores share one phone number, which is exactly what the checks look for.
async function customer() {
  const c = await fx.customer();
  await db().address.updateMany({ where: { userId: c.userId }, data: { phone: randomPhone() } });
  return c;
}
async function store() {
  const s = await fx.store();
  await db().merchant.update({ where: { id: s.merchantId }, data: { phone: randomPhone() } });
  return s;
}
const overview = async (path: string, token: string) =>
  (await api().get(path).set(bearer(token)).expect(200)).body as ReferralOverview;
const enter = (path: string, token: string, code: string) =>
  api().post(path).set(bearer(token)).send({ code });
const device = (userId: string, deviceId: string) =>
  db().userDevice.create({ data: { userId, deviceId, platform: 'android', app: 'customer' } });
const points = async (userId: string) =>
  (await db().pointsAccount.findUnique({ where: { userId } }))?.balance ?? 0;
const balance = async (ownerId: string) =>
  (await db().wallet.findFirst({ where: { ownerId, purpose: 'main' } }))?.balanceCentavos ?? 0n;
const referralOf = async (refereeId: string) =>
  must(await db().referral.findFirst({ where: { refereeId } }));
const run = () => payReferrals({ db: db() });

/** A new customer who used the referrer's code. */
async function invited(referrer: Awaited<ReturnType<typeof customer>>) {
  const { code } = await overview('/v1/me/referral', referrer.token);
  const friend = await customer();
  await enter('/v1/me/referral', friend.token, code.toLowerCase()).expect(201);
  return friend;
}

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
  anyStore = await store();
});
afterAll(async () => ctx.close());

describe('customers', () => {
  it('both get points once, after the first delivered order', async () => {
    const a = await customer();
    const b = await invited(a);
    await run();
    expect(await points(a.userId)).toBe(0);

    await fx.pastOrder(anyStore.merchantId, b.userId);
    await run();
    await run();
    await fx.pastOrder(anyStore.merchantId, b.userId);
    await Promise.all([run(), run()]);
    expect([await points(a.userId), await points(b.userId)]).toEqual([50, 50]);
    const r = await referralOf(b.userId);
    expect(r).toMatchObject({ status: 'rewarded', rewardPoints: 50, rewardCentavos: 0n });

    expect(await overview('/v1/me/referral', a.token)).toMatchObject({
      kind: 'customer',
      rewardPoints: 50,
      ordersNeeded: 1,
      pendingCount: 0,
      rewardedCount: 1,
      wasReferred: false,
    });
    expect((await overview('/v1/me/referral', b.token)).wasReferred).toBe(true);
    const list = await api().get('/v1/me/referrals').set(bearer(a.token)).expect(200);
    expect((list.body as { items: Referral[] }).items).toMatchObject([
      { id: r.id, status: 'rewarded' },
    ]);
    const push = await db().outboxEvent.findFirst({ where: { aggregateId: r.id } });
    expect((push?.push as { userIds: string[] }).userIds.sort()).toEqual(
      [a.userId, b.userId].sort(),
    );
  });

  it('refuses own, unknown, second, swapped and late codes', async () => {
    const a = await customer();
    const { code } = await overview('/v1/me/referral', a.token);
    await enter('/v1/me/referral', a.token, code).expect(400);
    await enter('/v1/me/referral', a.token, 'NOSUCH99').expect(404);

    const b = await invited(a);
    const other = await overview('/v1/me/referral', (await customer()).token);
    await enter('/v1/me/referral', b.token, other.code).expect(409);
    const back = await overview('/v1/me/referral', b.token);
    await enter('/v1/me/referral', a.token, back.code).expect(400);

    const buyer = await customer();
    await fx.pastOrder(anyStore.merchantId, buyer.userId);
    await enter('/v1/me/referral', buyer.token, code).expect(409);
    const old = await customer();
    await db().user.update({
      where: { id: old.userId },
      data: { createdAt: new Date(Date.now() - 15 * 86_400_000) },
    });
    await enter('/v1/me/referral', old.token, code).expect(409);
  });
});

describe('fraud checks', () => {
  it('a shared device holds the reward until an admin approves it', async () => {
    const a = await customer();
    const b = await invited(a);
    const phone = randomUUID();
    await device(a.userId, phone);
    await device(b.userId, phone);
    await fx.pastOrder(anyStore.merchantId, b.userId);
    await run();
    const r = await referralOf(b.userId);
    expect(r).toMatchObject({ status: 'review', flagReasons: ['same_device'] });
    expect(await points(a.userId)).toBe(0);
    // The referrer isn't told about the check.
    const list = await api().get('/v1/me/referrals').set(bearer(a.token)).expect(200);
    expect((list.body as { items: Referral[] }).items[0]?.status).toBe('pending');

    const queue = await asAdmin('get', '/referrals?kind=customer&limit=100').expect(200);
    expect((queue.body as { items: AdminReferral[] }).items.map((i) => i.id)).toContain(r.id);
    const decide = (approve: boolean) =>
      asAdmin('post', `/referrals/${r.id}/decide`).send({ approve, note: 'Siblings, one phone' });
    await decide(true).expect(200);
    await run();
    expect([await points(a.userId), await points(b.userId)]).toEqual([50, 50]);
    await decide(false).expect(409);
    expect(await db().auditLog.count({ where: { targetId: r.id } })).toBe(1);
  });

  it('catches a shared phone number and one device behind several new accounts', async () => {
    const a = await customer();
    const [b, c] = [await invited(a), await invited(a)];
    const { phone } = must(await db().user.findUnique({ where: { id: a.userId } }));
    await db().address.updateMany({
      where: { userId: b.userId },
      data: { phone: must(phone) },
    });
    const shared = randomUUID();
    await device(b.userId, shared);
    await device(c.userId, shared);
    for (const x of [b, c]) await fx.pastOrder(anyStore.merchantId, x.userId);
    await run();
    expect((await referralOf(b.userId)).flagReasons.sort()).toEqual([
      'device_reused',
      'same_phone',
    ]);
    const second = await referralOf(c.userId);
    expect(second).toMatchObject({ status: 'review', flagReasons: ['device_reused'] });
    await asAdmin('post', `/referrals/${second.id}/decide`)
      .send({ approve: false, note: 'Farmed accounts' })
      .expect(200);
    await run();
    expect(await points(a.userId)).toBe(0);
  });
});

describe('riders', () => {
  it('the referrer gets 300 pesos after the 10th delivery', async () => {
    const [a, b] = [await fx.rider(), await fx.rider()];
    const { code } = await overview('/v1/rider/referral', a.token);
    const c = await customer();
    // A customer's code is not a rider's code.
    const wrong = await overview('/v1/me/referral', c.token);
    await enter('/v1/rider/referral', b.token, wrong.code).expect(404);
    await enter('/v1/rider/referral', b.token, code).expect(201);
    for (let i = 0; i < 9; i++) {
      await fx.pastOrder(anyStore.merchantId, c.userId, { riderId: b.riderId });
    }
    await run();
    expect(await balance(a.riderId)).toBe(0n);
    await fx.pastOrder(anyStore.merchantId, c.userId, { riderId: b.riderId });
    await run();
    await run();
    expect(await balance(a.riderId)).toBe(30_000n);
    expect(await balance(b.riderId)).toBe(0n);
    await enter('/v1/rider/referral', b.token, code).expect(409);
  });
});

describe('stores', () => {
  it('the referring store gets 500 pesos after 10 real orders', async () => {
    const [a, b] = [await store(), await store()];
    const { code } = await overview(`${a.base}/referral`, a.owner);
    await enter(`${a.base}/referral`, a.owner, code).expect(400);
    await enter(`${b.base}/referral`, b.kitchen, code).expect(403);
    await enter(`${b.base}/referral`, b.owner, code).expect(201);
    // The new store's own people don't count.
    for (let i = 0; i < 10; i++) await fx.pastOrder(b.merchantId, b.ownerId);
    await run();
    expect(await balance(a.merchantId)).toBe(0n);
    const c = await customer();
    for (let i = 0; i < 10; i++) await fx.pastOrder(b.merchantId, c.userId);
    await run();
    await run();
    expect(await balance(a.merchantId)).toBe(50_000n);
    const entries = await db().walletTransaction.findMany({
      where: { wallet: { ownerId: a.merchantId } },
    });
    expect(entries).toMatchObject([{ type: 'bonus', amountCentavos: 50_000n }]);
    const list = await api().get(`${a.base}/referrals`).set(bearer(a.owner)).expect(200);
    expect((list.body as { items: Referral[] }).items).toMatchObject([
      { name: b.merchant.name, status: 'rewarded' },
    ]);
  });

  it('holds the reward when the referring store was suspended meanwhile', async () => {
    const [a, b] = [await store(), await store()];
    const { code } = await overview(`${a.base}/referral`, a.owner);
    await enter(`${b.base}/referral`, b.owner, code).expect(201);
    const c = await customer();
    for (let i = 0; i < 10; i++) await fx.pastOrder(b.merchantId, c.userId);
    await db().merchant.update({ where: { id: a.merchantId }, data: { status: 'suspended' } });
    await run();
    const r = await db().referral.findFirst({ where: { refereeMerchantId: b.merchantId } });
    expect(r).toMatchObject({ status: 'review', flagReasons: ['referrer_inactive'] });
    expect(await balance(a.merchantId)).toBe(0n);
  });
});
