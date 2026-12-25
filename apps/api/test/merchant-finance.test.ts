import { randomUUID } from 'node:crypto';
import type { AdSpend, MerchantSettlement, PayoutAccount } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownerAccount, PlatformAccount, platformAccount } from '../src/modules/ledger/accounts.js';
import { postJournal } from '../src/modules/ledger/journal.js';
import { orderClosedKey } from '../src/modules/ledger/order-postings.js';
import { settleMerchant } from '../src/modules/settlements/service.js';
import { renderStatement } from '../src/modules/settlements/statement.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';
import { pdfText } from './pdf-text.js';

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
const fx = fixtures(() => ctx);
type Store = Awaited<ReturnType<typeof fx.store>>;

const HOUR = 3_600_000;
const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
const get = (s: Store, path: string, token = s.owner) =>
  api().get(`${s.base}${path}`).set(bearer(token));
const post = (s: Store, path: string, body: object = {}, token = s.owner) =>
  api().post(`${s.base}${path}`).set(bearer(token)).send(body);
const gcash = (s: Store) => ({
  method: 'gcash',
  accountName: s.merchant.name,
  accountNumber: randomPhone(),
});

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

describe('payout account changes', () => {
  it('need two-step sign-in and a fresh code once the store is approved', async () => {
    const s = await fx.store();
    const noTwoStep = await post(s, '/payout-accounts', gcash(s)).expect(403);
    expect(noTwoStep.body.error.details).toMatchObject({ reason: 'two_factor_required' });

    await fx.totpCode(s.ownerId);
    const noCode = await post(s, '/payout-accounts', gcash(s)).expect(403);
    expect(noCode.body.error.details).toMatchObject({ reason: 'two_factor_code_required' });
    const wrong = await post(s, '/payout-accounts', { ...gcash(s), totpCode: '000000' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('OTP_INVALID');

    const code = await fx.totpCode(s.ownerId);
    const a = (await post(s, '/payout-accounts', { ...gcash(s), totpCode: code }).expect(201))
      .body as PayoutAccount;
    // The same code cannot be used twice.
    await post(s, '/payout-accounts', { ...gcash(s), totpCode: code }).expect(400);

    await post(s, `/payout-accounts/${a.id}/default`).expect(403);
    await post(s, `/payout-accounts/${a.id}/default`, {
      totpCode: await fx.totpCode(s.ownerId),
    }).expect(200);
    await api().delete(`${s.base}/payout-accounts/${a.id}`).set(bearer(s.owner)).expect(403);
    await api()
      .delete(`${s.base}/payout-accounts/${a.id}`)
      .set(bearer(s.owner))
      .send({ totpCode: await fx.totpCode(s.ownerId) })
      .expect(204);
    const audit = await db().auditLog.count({
      where: { merchantId: s.merchantId, action: { startsWith: 'merchant.payout_account.' } },
    });
    expect(audit).toBe(3);
  });

  it('locks after five wrong codes', async () => {
    const s = await fx.store();
    await fx.totpCode(s.ownerId);
    for (let i = 0; i < 5; i++) {
      await post(s, '/payout-accounts', { ...gcash(s), totpCode: '000000' }).expect(400);
    }
    const locked = await post(s, '/payout-accounts', {
      ...gcash(s),
      totpCode: await fx.totpCode(s.ownerId),
    });
    expect(locked.status).toBe(429);
  });

  it('need no code while the store is still applying', async () => {
    const s = await fx.store();
    await db().merchant.update({ where: { id: s.merchantId }, data: { status: 'draft' } });
    await post(s, '/payout-accounts', gcash(s)).expect(201);
  });
});

describe('settlement breakdown', () => {
  it('splits refunds and Cancellation Protection out of adjustments', async () => {
    const s = await fx.store();
    const customer = await fx.customer();
    const account = (
      await post(s, '/payout-accounts', {
        ...gcash(s),
        totpCode: await fx.totpCode(s.ownerId),
      }).expect(201)
    ).body as PayoutAccount;
    await db().payoutAccount.update({
      where: { id: account.id },
      data: { createdAt: new Date(Date.now() - 25 * HOUR) },
    });

    const delivered = await fx.pastOrder(s.merchantId, customer.userId);
    const cancelled = await fx.pastOrder(s.merchantId, customer.userId, { status: 'cancelled' });
    const store = ownerAccount('merchant', s.merchantId);
    const variance = platformAccount(PlatformAccount.VARIANCE);
    const promo = platformAccount(PlatformAccount.PROMO_EXPENSE);
    await db().$transaction(async (tx) => {
      await postJournal(tx, {
        key: `test:${randomUUID()}`,
        orderId: delivered.id,
        entries: [
          { account: store, amountCentavos: 100_000, type: 'earning', description: 'Sale' },
          { account: store, amountCentavos: -15_000, type: 'commission', description: 'Fee' },
          { account: variance, amountCentavos: -85_000, type: 'adjustment', description: 'T' },
        ],
      });
      await postJournal(tx, {
        key: `test:${randomUUID()}`,
        orderId: delivered.id,
        entries: [
          { account: store, amountCentavos: -2_000, type: 'refund', description: 'Refund' },
          { account: variance, amountCentavos: 2_000, type: 'adjustment', description: 'T' },
        ],
      });
      await postJournal(tx, {
        key: orderClosedKey(cancelled.id, 'cancelled'),
        orderId: cancelled.id,
        entries: [
          {
            account: store,
            amountCentavos: 5_000,
            type: 'adjustment',
            description: 'Cancellation Protection',
          },
          {
            account: promo,
            amountCentavos: -5_000,
            type: 'adjustment',
            description: 'Cancellation Protection',
          },
        ],
      });
      // An ordinary correction stays "other".
      await postJournal(tx, {
        key: `test:${randomUUID()}`,
        entries: [
          { account: store, amountCentavos: 1_000, type: 'adjustment', description: 'Fix' },
          { account: variance, amountCentavos: -1_000, type: 'adjustment', description: 'T' },
        ],
      });
    });

    const row = must(
      await db().$transaction((tx) =>
        settleMerchant(tx, s.merchantId, new Date(Date.now() + 25 * HOUR)),
      ),
    );
    const detail = (await get(s, `/settlements/${row.id}`).expect(200)).body as MerchantSettlement;
    expect(detail).toMatchObject({
      grossCentavos: 100_000,
      commissionCentavos: 15_000,
      adjustmentsCentavos: 4_000,
      refundsCentavos: -2_000,
      cancellationProtectionCentavos: 5_000,
      netPayableCentavos: 89_000,
    });
    const list = (await get(s, '/settlements').expect(200)).body as {
      items: MerchantSettlement[];
    };
    expect(list.items[0]).toMatchObject({ id: row.id, cancellationProtectionCentavos: 5_000 });

    // The ledger agrees: everything settled sums to the net.
    const settled = await db().settlementItem.aggregate({
      where: { settlementId: row.id },
      _sum: { amountCentavos: true },
    });
    expect(Number(settled._sum.amountCentavos)).toBe(detail.netPayableCentavos);
  });

  it('prints refunds and protection on the statement', async () => {
    const pdf = await renderStatement({
      id: randomUUID(),
      store: { name: 'Store', address: 'Butuan City' },
      periodStart: '2026-12-14',
      periodEnd: '2026-12-15',
      orderCount: 1,
      grossCentavos: 100_000,
      commissionCentavos: 15_000,
      feesCentavos: 0,
      adjustmentsCentavos: 4_000,
      refundsCentavos: -2_000,
      cancellationProtectionCentavos: 5_000,
      netPayableCentavos: 89_000,
      lines: [],
    });
    const text = pdfText(pdf);
    expect(text).toContain('Refunds');
    expect(text).toContain('Cancellation Protection credits');
    expect(text).toContain('1,000.00');
  });
});

describe('ad spend', () => {
  it('sums paid taps per campaign within the dates, for finance.view only', async () => {
    const s = await fx.store();
    const now = Date.now();
    const campaign = (name: string) =>
      db().adCampaign.create({
        data: {
          merchantId: s.merchantId,
          name,
          placement: 'home_banner',
          budgetCentavos: 100_000n,
          bidCentavos: 500n,
          status: 'active',
          startsAt: new Date(now - 48 * HOUR),
          endsAt: new Date(now + 48 * HOUR),
        },
      });
    const [a, b] = [await campaign('Lunch'), await campaign('Dinner')];
    const tap = (campaignId: string, charged: bigint, at = new Date(now - HOUR), kind = 'click') =>
      db().adImpression.create({
        data: {
          campaignId,
          kind,
          chargedCentavos: charged,
          dedupeKey: randomUUID(),
          occurredAt: at,
        },
      });
    await tap(a.id, 500n);
    await tap(a.id, 500n);
    await tap(a.id, 0n); // repeat tap, free
    await tap(b.id, 700n);
    await tap(b.id, 0n, new Date(now - HOUR), 'impression');
    await tap(b.id, 900n, new Date(now - 60 * 24 * HOUR)); // before the range

    const spend = (await get(s, '/ad-spend').expect(200)).body as AdSpend;
    expect(spend).toMatchObject({ totalCentavos: 1_700, taps: 3 });
    expect(spend.campaigns).toEqual([
      { id: a.id, name: 'Lunch', taps: 2, spentCentavos: 1_000 },
      { id: b.id, name: 'Dinner', taps: 1, spentCentavos: 700 },
    ]);
    await get(s, '/ad-spend', s.kitchen).expect(403);
    await get(s, '/ad-spend?from=2026-12-10&to=2026-12-01').expect(400);
  });
});
