import { randomUUID } from 'node:crypto';
import type {
  AdminPayout,
  Payout,
  PayoutAccount,
  PayoutDestination,
  RiderWallet,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type LedgerAccount,
  ownerAccount,
  PlatformAccount,
  platformAccount,
} from '../src/modules/ledger/accounts.js';
import { journalIdFor, postJournal } from '../src/modules/ledger/journal.js';
import { verifyLedger } from '../src/modules/ledger/verify.js';
import { nextBusinessDay } from '../src/modules/payouts/cashout.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
let admin = '';
let zoneId = '';
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.9.9.9';
const HOUR = 3_600_000;

const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
const balance = async (a: LedgerAccount) =>
  (await db().wallet.findUnique({ where: { ownerType_ownerId_purpose: a } }))?.balanceCentavos ??
  0n;

type Rider = Awaited<ReturnType<typeof fx.rider>>;
const get = (r: Rider, path: string) => api().get(`/v1/rider${path}`).set(bearer(r.token));
const post = (r: Rider, path: string, body: object = {}) =>
  api().post(`/v1/rider${path}`).set(bearer(r.token)).send(body);
const cashout = (r: Rider, amountCentavos: number, accountId: string, key: string = randomUUID()) =>
  post(r, '/payouts', { amountCentavos, payoutAccountId: accountId }).set('Idempotency-Key', key);
const adminPost = (path: string, body: object = {}) =>
  api()
    .post(`/v1/admin/payouts/${path}`)
    .set('x-forwarded-for', ADMIN_IP)
    .set(bearer(admin))
    .send(body);
const adminGet = (path: string) =>
  api().get(`/v1/admin/payouts${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(admin));

const gcash = (accountNumber = randomPhone(), accountName = 'Pedro Santos') => ({
  method: 'gcash',
  accountName,
  accountNumber,
});

/** Adds an account and ages it past the cooling-off period. */
async function account(r: Rider, body: object = gcash()): Promise<PayoutAccount> {
  const a = (await post(r, '/payout-accounts', body).expect(201)).body as PayoutAccount;
  await db().payoutAccount.update({
    where: { id: a.id },
    data: { createdAt: new Date(Date.now() - 25 * HOUR) },
  });
  return a;
}

/** Rider "Pedro Santos" with `earned` centavos in the wallet. */
async function rider(earned = 100_000): Promise<Rider> {
  const r = await fx.rider();
  await db().user.update({
    where: { id: r.userId },
    data: { firstName: 'Pedro', lastName: 'Santos' },
  });
  await db().$transaction((tx) =>
    postJournal(tx, {
      key: `test-earning:${r.riderId}`,
      entries: [
        {
          account: ownerAccount('rider', r.riderId),
          amountCentavos: earned,
          type: 'earning',
          description: 'Test',
        },
        {
          account: platformAccount(PlatformAccount.COD_RECEIVABLE),
          amountCentavos: -earned,
          type: 'cod',
          description: 'Test',
        },
      ],
    }),
  );
  return r;
}

/** A finished order whose COD cash the rider collected `hoursAgo`. */
async function codCash(r: Rider, amount: bigint, hoursAgo: number) {
  const s = await fx.store();
  const item = await fx.product(s.merchantId);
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
  await db().codCollection.create({
    data: {
      riderId: r.riderId,
      orderId: (placed.body as { id: string }).id,
      dueCentavos: amount,
      amountCentavos: amount,
      collectedAt: new Date(Date.now() - hoursAgo * HOUR),
    },
  });
  await db().rider.update({
    where: { id: r.riderId },
    data: { codBalanceCentavos: { increment: amount } },
  });
}

beforeAll(async () => {
  ctx = await buildTestApp();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
  zoneId = (await fx.zone()).id;
});
afterAll(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});

describe('payout accounts', () => {
  it('stores the number encrypted, shows only the last digits and tells the rider', async () => {
    const r = await rider();
    const number = randomPhone();
    const res = await post(r, '/payout-accounts', gcash(number)).expect(201);
    const a = res.body as PayoutAccount;
    expect(a).toMatchObject({ accountLast4: number.slice(-4), isDefault: true });
    expect(JSON.stringify(res.body)).not.toContain(number);
    const row = must(await db().payoutAccount.findUnique({ where: { id: a.id } }));
    expect(JSON.stringify(row)).not.toContain(number);
    const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: a.id } }));
    expect(event.push).toMatchObject({ titleKey: 'notifications:payoutAccountAdded.title' });

    await post(r, '/payout-accounts', gcash(number)).expect(409);
    await post(r, '/payout-accounts', gcash('0917')).expect(400);
    const bank = await post(r, '/payout-accounts', {
      method: 'bank',
      bankCode: 'bpi',
      accountName: 'Pedro Santos',
      accountNumber: '1234-5678 90',
    }).expect(201);
    expect(bank.body).toMatchObject({ bankCode: 'BPI', accountLast4: '7890', isDefault: false });

    // Removing the default wipes its number and promotes the other one.
    await api().delete(`/v1/rider/payout-accounts/${a.id}`).set(bearer(r.token)).expect(204);
    expect(await db().payoutAccount.findUnique({ where: { id: a.id } })).toMatchObject({
      accountNumberEnc: '',
      isDefault: false,
    });
    const list = await get(r, '/payout-accounts').expect(200);
    expect(list.body.items).toMatchObject([
      { id: (bank.body as PayoutAccount).id, isDefault: true },
    ]);
  });

  it("keeps other riders out of one's accounts and cashouts", async () => {
    const [mine, other] = [await rider(), await rider()];
    const a = await account(mine);
    const p = (await cashout(mine, 10_000, a.id).expect(201)).body as Payout;
    await cashout(other, 10_000, a.id).expect(404);
    await post(other, `/payouts/${p.id}/cancel`).expect(404);
    await post(other, `/payout-accounts/${a.id}/default`).expect(404);
    await api().delete(`/v1/rider/payout-accounts/${a.id}`).set(bearer(other.token)).expect(404);
    const customer = fx.tokenFor(other.userId, ['customer'], 'customer');
    await api().get('/v1/rider/wallet').set(bearer(customer)).expect(403);
  });
});

describe('cashout', () => {
  it('takes the money at once, is sent by ops, and pays out exactly once', async () => {
    const r = await rider();
    const number = randomPhone();
    const a = await account(r, gcash(number));
    const key = randomUUID();
    const before = await balance(platformAccount(PlatformAccount.PAYOUTS_CLEARING));
    const cash = await balance(platformAccount(PlatformAccount.CASH_CLEARING));

    const p = (await cashout(r, 40_000, a.id, key).expect(201)).body as Payout;
    expect(p).toMatchObject({ status: 'pending', underReview: false, scheduledFor: null });
    expect((await cashout(r, 40_000, a.id, key).expect(200)).body).toMatchObject({ id: p.id });
    await cashout(r, 41_000, a.id, key).expect(409);
    expect(await balance(ownerAccount('rider', r.riderId))).toBe(60_000n);
    expect(await balance(platformAccount(PlatformAccount.PAYOUTS_CLEARING))).toBe(before + 40_000n);

    await adminGet(`/${p.id}/destination`).expect(409);
    await adminPost(`${p.id}/complete`, { reference: 'early-ref' }).expect(409);
    const starts = await Promise.all([adminPost(`${p.id}/start`), adminPost(`${p.id}/start`)]);
    expect(starts.map((x) => x.status).sort()).toEqual([200, 409]);
    const dest = (await adminGet(`/${p.id}/destination`).expect(200)).body as PayoutDestination;
    expect(dest).toMatchObject({ accountNumber: number, amountCentavos: 40_000 });
    // Once someone is sending it, the rider can't take it back or drop the account.
    await post(r, `/payouts/${p.id}/cancel`).expect(409);
    await api().delete(`/v1/rider/payout-accounts/${a.id}`).set(bearer(r.token)).expect(409);

    const reference = `GC-${randomUUID()}`;
    const done = await Promise.all([
      adminPost(`${p.id}/complete`, { reference }),
      adminPost(`${p.id}/complete`, { reference }),
    ]);
    expect(done.map((x) => x.status).sort()).toEqual([200, 409]);
    await adminPost(`${p.id}/fail`, { reason: 'too late' }).expect(409);
    expect(await balance(platformAccount(PlatformAccount.PAYOUTS_CLEARING))).toBe(before);
    expect(await balance(platformAccount(PlatformAccount.CASH_CLEARING))).toBe(cash + 40_000n);
    expect(await balance(ownerAccount('rider', r.riderId))).toBe(60_000n);

    const list = await get(r, '/payouts').expect(200);
    expect(list.body.items).toMatchObject([
      { id: p.id, status: 'paid', providerReference: reference },
    ]);
    const tx = await get(r, '/wallet/transactions').expect(200);
    expect(tx.body.items[0]).toMatchObject({ type: 'payout', amountCentavos: -40_000 });
    const audits = await db().auditLog.findMany({ where: { targetId: p.id } });
    expect(audits.map((x) => x.action).sort()).toEqual([
      'payout.complete',
      'payout.destination.view',
      'payout.start',
    ]);

    // One transfer can't settle two cashouts.
    const second = (await cashout(r, 10_000, a.id).expect(201)).body as Payout;
    await adminPost(`${second.id}/start`).expect(200);
    await adminPost(`${second.id}/complete`, { reference }).expect(409);
    expect(
      await db().walletTransaction.count({
        where: { journalId: journalIdFor(`payout:${second.id}:paid`) },
      }),
    ).toBe(0);
  });

  it('gives the money back when it fails or is cancelled, and frees the daily limits', async () => {
    const r = await rider();
    const a = await account(r);
    for (const end of ['cancel', 'fail', 'fail-sending'] as const) {
      const p = (await cashout(r, 50_000, a.id).expect(201)).body as Payout;
      if (end === 'cancel') await post(r, `/payouts/${p.id}/cancel`).expect(200);
      else {
        if (end === 'fail-sending') await adminPost(`${p.id}/start`).expect(200);
        await adminPost(`${p.id}/fail`, { reason: 'Wrong number' }).expect(200);
        const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: p.id } }));
        expect(event.push).toMatchObject({ params: { reason: 'Wrong number' } });
      }
      expect(await balance(ownerAccount('rider', r.riderId))).toBe(100_000n);
    }
    expect((await get(r, '/wallet').expect(200)).body).toMatchObject({ cashoutsLeftToday: 2 });
  });

  it('enforces the minimum, the balance and both daily limits, even in parallel', async () => {
    const r = await rider(700_000);
    const a = await account(r);
    const low = await cashout(r, 9_999, a.id).expect(400);
    expect(low.body.error.details).toMatchObject({ reason: 'below_minimum' });
    const high = await cashout(r, 500_001, a.id).expect(409);
    expect(high.body.error.details).toMatchObject({ reason: 'daily_amount' });

    const race = await Promise.all([1, 2, 3].map(() => cashout(r, 100_000, a.id)));
    expect(race.map((x) => x.status).sort()).toEqual([201, 201, 409]);
    expect(must(race.find((x) => x.status === 409)).body.error.details).toMatchObject({
      reason: 'daily_count',
    });
    expect((await get(r, '/wallet').expect(200)).body).toMatchObject({
      balanceCentavos: 500_000,
      cashoutAvailableCentavos: 0,
      cashoutsLeftToday: 0,
    } satisfies Partial<RiderWallet>);

    const poor = await rider(15_000);
    const res = await cashout(poor, 15_001, (await account(poor)).id).expect(422);
    expect(res.body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(await db().payout.count({ where: { riderId: poor.riderId } })).toBe(0);
  });

  it('refuses a new account for 24 hours', async () => {
    const r = await rider();
    const a = (await post(r, '/payout-accounts', gcash()).expect(201)).body as PayoutAccount;
    const res = await cashout(r, 10_000, a.id).expect(409);
    expect(res.body.error.details).toMatchObject({
      reason: 'account_cooling',
      usableFrom: a.usableFrom,
    });
  });

  it('is blocked by overdue COD cash until it is really remitted', async () => {
    const r = await rider();
    const a = await account(r);
    await codCash(r, 20_000n, 2);
    expect((await get(r, '/wallet').expect(200)).body).toMatchObject({ overdueCodCentavos: 0 });
    await codCash(r, 30_000n, 30);
    const res = await cashout(r, 10_000, a.id).expect(409);
    expect(res.body.error.details).toMatchObject({
      reason: 'cod_overdue',
      overdueCentavos: 30_000,
    });

    // A claimed but unconfirmed remittance doesn't lift the block.
    await post(r, '/cod/remittances', { amountCentavos: 30_000, method: 'cash_hub' }).expect(201);
    await cashout(r, 10_000, a.id).expect(409);
    await db().codRemittance.updateMany({
      where: { riderId: r.riderId },
      data: { status: 'rejected' },
    });
    // Part payment counts toward the overdue amount; paying the rest from earnings clears it.
    const offset = (amountCentavos: number) =>
      post(r, '/cod/remittances', { amountCentavos, method: 'wallet_offset' }).expect(201);
    await offset(10_000);
    expect((await get(r, '/wallet').expect(200)).body).toMatchObject({
      overdueCodCentavos: 20_000,
      cashoutAvailableCentavos: 0,
    });
    await offset(20_000);
    await cashout(r, 10_000, a.id).expect(201);
  });

  it('holds suspicious cashouts for an admin', async () => {
    const number = randomPhone();
    const first = await rider();
    await account(first, gcash(number));
    const r = await rider();
    const shared = await account(r, gcash(number));
    const p = (await cashout(r, 10_000, shared.id).expect(201)).body as Payout;
    expect(p.underReview).toBe(true);
    expect(p).not.toHaveProperty('reviewReasons');

    const queue = async (q: string) =>
      (
        (await adminGet(`?queue=${q}&payeeId=${r.riderId}`).expect(200)).body as {
          items: AdminPayout[];
        }
      ).items;
    expect(await queue('review')).toMatchObject([{ id: p.id, reviewReasons: ['shared_account'] }]);
    expect(await queue('ready')).toEqual([]);
    await adminPost(`${p.id}/start`).expect(409);
    await adminPost(`${p.id}/release`).expect(200);
    await adminPost(`${p.id}/release`).expect(409);
    expect(await queue('ready')).toMatchObject([{ id: p.id, underReview: false }]);
    await adminPost(`${p.id}/start`).expect(200);

    const wrongName = await account(r, gcash(randomPhone(), 'Maria Reyes'));
    await cashout(r, 10_000, wrongName.id).expect(201);
    expect(await queue('review')).toMatchObject([{ reviewReasons: ['name_mismatch'] }]);
  });

  it('sends bank transfers on the next business day', async () => {
    const r = await rider();
    const a = await account(r, {
      method: 'bank',
      bankCode: 'BDO',
      accountName: 'SANTOS, PEDRO',
      accountNumber: String(Date.now()),
    });
    const p = (await cashout(r, 10_000, a.id).expect(201)).body as Payout;
    expect(p.underReview).toBe(false);
    expect(Date.parse(must(p.scheduledFor))).toBeGreaterThan(Date.now());
    await adminPost(`${p.id}/start`).expect(409);

    // Friday 11 PM and Saturday go to Monday; a holiday Monday to Tuesday; 9 AM Manila = 1 AM UTC.
    const monday = '2026-12-21T01:00:00.000Z';
    expect(nextBusinessDay(new Date('2026-12-18T15:00:00Z'), []).toISOString()).toBe(monday);
    expect(nextBusinessDay(new Date('2026-12-19T02:00:00Z'), []).toISOString()).toBe(monday);
    expect(nextBusinessDay(new Date('2026-12-18T15:00:00Z'), ['2026-12-21']).toISOString()).toBe(
      '2026-12-22T01:00:00.000Z',
    );
    // 00:30 Tuesday in Manila is still Monday in UTC.
    expect(nextBusinessDay(new Date('2026-12-21T16:30:00Z'), []).toISOString()).toBe(
      '2026-12-23T01:00:00.000Z',
    );
  });

  it('leaves the ledger balanced', async () => {
    const check = await verifyLedger(db());
    expect(check.unbalancedJournals).toEqual([]);
    expect(check.driftedWallets).toEqual([]);
  });
});
