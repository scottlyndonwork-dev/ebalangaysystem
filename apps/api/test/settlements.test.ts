import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import type {
  AdminPayout,
  MerchantBalance,
  PayoutAccount,
  Settlement,
  SettlementItem,
  WalletTransactionType,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownerAccount, PlatformAccount, platformAccount } from '../src/modules/ledger/accounts.js';
import { postJournal } from '../src/modules/ledger/journal.js';
import { verifyLedger } from '../src/modules/ledger/verify.js';
import { settleMerchant, settleMerchants } from '../src/modules/settlements/service.js';
import { renderStatement } from '../src/modules/settlements/statement.js';
import { dispatchKit, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
let admin = '';
let zoneId = '';
const fx = fixtures(() => ctx);
const { riderPost, legUrl, dropoffOf, pickedUp } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);
const ADMIN_IP = '10.7.7.7';
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
type Store = Awaited<ReturnType<typeof fx.store>>;
const get = (s: Store, path: string, token = s.owner) =>
  api().get(`${s.base}${path}`).set(bearer(token));
const post = (s: Store, path: string, body: object = {}, token = s.owner) =>
  api().post(`${s.base}${path}`).set(bearer(token)).send(body);
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(admin));

const balance = async (s: Store) =>
  (
    await db().wallet.findUnique({
      where: { ownerType_ownerId_purpose: ownerAccount('merchant', s.merchantId) },
    })
  )?.balanceCentavos ?? 0n;

/** One journal on the store's wallet, e.g. a sale and its commission. */
const book = (s: Store, lines: [WalletTransactionType, number][]) =>
  db().$transaction((tx) =>
    postJournal(tx, {
      key: `test:${randomUUID()}`,
      entries: [
        ...lines.map(([type, amountCentavos]) => ({
          account: ownerAccount('merchant', s.merchantId),
          amountCentavos,
          type,
          description: `Test ${type}`,
          allowOverdraft: true,
        })),
        {
          account: platformAccount(PlatformAccount.VARIANCE),
          amountCentavos: -lines.reduce((sum, [, v]) => sum + v, 0),
          type: 'adjustment' as const,
          description: 'Test',
        },
      ],
    }),
  );

async function addAccount(s: Store, body: object = {}, ageHours = 25): Promise<PayoutAccount> {
  const res = await post(s, '/payout-accounts', {
    method: 'gcash',
    accountName: s.merchant.name,
    accountNumber: randomPhone(),
    ...body,
  }).expect(201);
  const a = res.body as PayoutAccount;
  await db().payoutAccount.update({ where: { id: a.id }, data: { createdAt: ago(ageHours) } });
  return a;
}

async function storeWithAccount(): Promise<Store> {
  const s = await fx.store();
  await addAccount(s);
  return s;
}

/** Settles as if the interval had passed, then makes that settlement a day old. */
async function settle(s: Store): Promise<Settlement | null> {
  const row = await db().$transaction((tx) =>
    settleMerchant(tx, s.merchantId, new Date(Date.now() + 25 * HOUR)),
  );
  if (!row) return null;
  await db().settlement.update({ where: { id: row.id }, data: { cutoffAt: ago(25) } });
  return (await get(s, `/settlements/${row.id}`).expect(200)).body as Settlement;
}

async function pay(payoutId: string, reference = `GC-${randomUUID()}`) {
  await asAdmin('post', `/payouts/${payoutId}/start`).expect(200);
  await asAdmin('post', `/payouts/${payoutId}/complete`).send({ reference }).expect(200);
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

describe('store payout accounts', () => {
  it('are changed by the owner only and seen with finance.view', async () => {
    const s = await fx.store();
    const number = randomPhone();
    const body = { method: 'gcash', accountName: 'Any Name', accountNumber: number };
    const viewer = await fx.user(['merchant_staff']);
    await db().merchantStaff.create({
      data: {
        merchantId: s.merchantId,
        userId: viewer.id,
        displayName: 'Books',
        rolePreset: 'manager',
        permissions: ['finance.view'],
      },
    });
    const viewerToken = fx.tokenFor(viewer.id, ['merchant_staff'], 'merchant');

    await post(s, '/payout-accounts', body, s.kitchen).expect(403);
    await post(s, '/payout-accounts', body, viewerToken).expect(403);
    const a = (await post(s, '/payout-accounts', body).expect(201)).body as PayoutAccount;
    expect(JSON.stringify(a)).not.toContain(number);
    const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: a.id } }));
    expect(event.push).toMatchObject({
      app: 'merchant',
      titleKey: 'notifications:storePayoutAccountAdded.title',
      userIds: expect.arrayContaining([s.ownerId, viewer.id]),
    });

    for (const path of ['/payout-accounts', '/balance', '/transactions', '/settlements']) {
      await get(s, path, s.kitchen).expect(403);
      await get(s, path, viewerToken).expect(200);
    }
    const other = await fx.store();
    await post(other, `/payout-accounts/${a.id}/default`).expect(404);
    await api()
      .delete(`${other.base}/payout-accounts/${a.id}`)
      .set(bearer(other.owner))
      .expect(404);
    await api().delete(`${s.base}/payout-accounts/${a.id}`).set(bearer(viewerToken)).expect(403);
    await api().delete(`${s.base}/payout-accounts/${a.id}`).set(bearer(s.owner)).expect(204);
  });
});

describe('settlement', () => {
  it('pays a delivered order through the payout queue, once, with a statement', async () => {
    const j = await pickedUp(1000, undefined, { price: 50_050 });
    const due = must(await db().order.findUnique({ where: { id: j.orderId } })).totalCentavos;
    await riderPost(j.r, legUrl(j.job, dropoffOf(j.job, j.orderId), 'deliver'))
      .field('collectedCentavos', String(due))
      .attach('photo', await proofPhoto(), 'proof.jpg')
      .expect(200);
    const o = must(await db().order.findUnique({ where: { id: j.orderId } }));
    const { s } = j;
    await addAccount(s);
    await book(s, [['refund', -500]]);
    const net = Number(o.merchantNetCentavos) - 500;

    const before = (await get(s, '/balance').expect(200)).body as MerchantBalance;
    expect(before).toMatchObject({ balanceCentavos: net, unsettledCentavos: net, blockedBy: null });
    expect(Date.parse(must(before.nextSettlementAt))).toBeGreaterThan(Date.now() + 23 * HOUR);
    // Not due yet.
    expect(await db().$transaction((tx) => settleMerchant(tx, s.merchantId))).toBeNull();

    const st = must(await settle(s));
    expect(st).toMatchObject({
      status: 'closed',
      orderCount: 1,
      grossCentavos: Number(o.subtotalCentavos),
      commissionCentavos: Number(o.commissionCentavos),
      netPayableCentavos: net,
      payout: { status: 'pending', amountCentavos: net, underReview: false },
    });
    expect(
      st.grossCentavos - st.commissionCentavos - st.feesCentavos + st.adjustmentsCentavos,
    ).toBe(net);
    expect(await balance(s)).toBe(0n);
    expect(await settle(s)).toBeNull();

    const items = (await get(s, `/settlements/${st.id}/items?limit=1`).expect(200)).body as {
      items: SettlementItem[];
      nextCursor: string;
    };
    expect(items.items).toHaveLength(1);
    const rest = await get(s, `/settlements/${st.id}/items?cursor=${items.nextCursor}`).expect(200);
    const all = [...items.items, ...(rest.body as { items: SettlementItem[] }).items];
    expect(all.reduce((sum, i) => sum + i.amountCentavos, 0)).toBe(net);
    expect(all).toContainEqual(expect.objectContaining({ type: 'order', orderCode: o.code }));

    const payoutId = must(st.payout).id;
    await pay(payoutId);
    expect((await get(s, `/settlements/${st.id}`).expect(200)).body).toMatchObject({
      status: 'paid',
      paidAt: expect.any(String),
      payout: { status: 'paid' },
    });
    const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: payoutId } }));
    expect(event.push).toMatchObject({
      app: 'merchant',
      userIds: [s.ownerId],
      titleKey: 'notifications:settlementPaid.title',
    });

    const link = await get(s, `/settlements/${st.id}/statement`).expect(200);
    const key = `merchants/${s.merchantId}/statements/${st.id}.pdf`;
    expect(link.body.url).toContain(key);
    expect(must(await ctx.storage.head('private', key)).contentType).toBe('application/pdf');
    await get(s, `/settlements/${st.id}/statement`).expect(200);
    await asAdmin('get', `/settlements/${st.id}/statement`).expect(200);

    const other = await fx.store();
    for (const path of ['', '/items', '/statement']) {
      await get(other, `/settlements/${st.id}${path}`).expect(404);
    }
  });

  it('settles once when two runs meet, and picks up later sales next time', async () => {
    const s = await storeWithAccount();
    await book(s, [
      ['earning', 50_000],
      ['commission', -7_500],
    ]);
    const later = new Date(Date.now() + 25 * HOUR);
    const runs = await Promise.all(
      [1, 2, 3].map(() => db().$transaction((tx) => settleMerchant(tx, s.merchantId, later))),
    );
    expect(runs.filter(Boolean)).toHaveLength(1);
    expect(await db().payout.count({ where: { merchantId: s.merchantId } })).toBe(1);

    await db().settlement.updateMany({
      where: { merchantId: s.merchantId },
      data: { cutoffAt: ago(25) },
    });
    await book(s, [['earning', 20_000]]);
    expect(await settle(s)).toMatchObject({ netPayableCentavos: 20_000 });
    expect(await balance(s)).toBe(0n);
  });

  it('carries small and negative amounts over', async () => {
    const s = await storeWithAccount();
    await book(s, [['earning', 9_999]]);
    expect(await settle(s)).toBeNull();
    expect((await get(s, '/balance')).body).toMatchObject({
      blockedBy: 'below_minimum',
      nextSettlementAt: null,
    });
    await book(s, [['refund', -15_000]]);
    expect(await settle(s)).toBeNull();
    await book(s, [['earning', 30_000]]);
    expect(await settle(s)).toMatchObject({
      grossCentavos: 39_999,
      adjustmentsCentavos: -15_000,
      netPayableCentavos: 24_999,
    });
  });

  it('waits for a usable account and for suspended stores', async () => {
    const s = await fx.store();
    await book(s, [['earning', 50_000]]);
    const blocked = async () => ((await get(s, '/balance')).body as MerchantBalance).blockedBy;
    expect(await blocked()).toBe('no_payout_account');
    expect(await settle(s)).toBeNull();
    const a = await addAccount(s, {}, 0);
    expect(await blocked()).toBe('account_cooling');
    await db().payoutAccount.update({ where: { id: a.id }, data: { createdAt: ago(25) } });
    await db().merchant.update({ where: { id: s.merchantId }, data: { status: 'suspended' } });
    expect(await blocked()).toBe('store_suspended');
    expect(await settle(s)).toBeNull();
    await db().merchant.update({ where: { id: s.merchantId }, data: { status: 'active' } });
    expect(await settle(s)).not.toBeNull();
  });

  it('runs every 24 hours, or 12 with a high Trust Score', async () => {
    const s = await storeWithAccount();
    await book(s, [['earning', 50_000]]);
    must(await settle(s));
    await book(s, [['earning', 50_000]]);
    const cutoff = (hours: number) =>
      db().settlement.updateMany({
        where: { merchantId: s.merchantId },
        data: { cutoffAt: ago(hours) },
      });
    const run = () => db().$transaction((tx) => settleMerchant(tx, s.merchantId));
    await cutoff(12);
    expect(await run()).toBeNull();
    await db().merchant.update({ where: { id: s.merchantId }, data: { trustScore: 80 } });
    expect((await get(s, '/balance')).body).toMatchObject({ intervalHours: 12 });
    await cutoff(11);
    expect(await run()).toBeNull();
    // A tick a few seconds early still counts.
    await cutoff(11.99);
    expect(await run()).not.toBeNull();
  });

  it('pays again after a failed payout: by an admin, or on its own to a new account', async () => {
    const s = await storeWithAccount();
    await book(s, [['earning', 50_000]]);
    const st = must(await settle(s));
    const first = must(st.payout);
    await asAdmin('post', `/settlements/${st.id}/retry`).expect(409);
    await asAdmin('post', `/payouts/${first.id}/fail`).send({ reason: 'GCash limit' }).expect(200);
    expect(await balance(s)).toBe(50_000n);
    const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: first.id } }));
    expect(event.push).toMatchObject({ titleKey: 'notifications:settlementFailed.title' });
    // The returned money belongs to the old settlement, not to a new one.
    expect(await settle(s)).toBeNull();

    const payouts = () =>
      db().payout.findMany({ where: { settlementId: st.id }, orderBy: { id: 'asc' } });
    await settleMerchants({ db: db() });
    expect(await payouts()).toHaveLength(1);
    const retried = await asAdmin('post', `/settlements/${st.id}/retry`).expect(200);
    const second = must((retried.body as Settlement).payout);
    expect(second).toMatchObject({ status: 'pending', amountCentavos: 50_000 });
    expect(second.id).not.toBe(first.id);
    await asAdmin('post', `/payouts/${second.id}/fail`).send({ reason: 'Closed' }).expect(200);

    const fresh = await addAccount(s);
    await post(s, `/payout-accounts/${fresh.id}/default`).expect(200);
    await settleMerchants({ db: db() });
    const third = must((await payouts())[2]);
    expect(third).toMatchObject({ status: 'pending', payoutAccountId: fresh.id });
    await pay(third.id);
    expect((await asAdmin('get', `/settlements/${st.id}`).expect(200)).body).toMatchObject({
      status: 'paid',
      payout: { id: third.id },
    });
    expect(await balance(s)).toBe(0n);
    await asAdmin('post', `/settlements/${st.id}/retry`).expect(409);
  });

  it('never pays a returned settlement the store can no longer cover', async () => {
    const s = await storeWithAccount();
    await book(s, [['earning', 50_000]]);
    const st = must(await settle(s));
    await asAdmin('post', `/payouts/${must(st.payout).id}/fail`)
      .send({ reason: 'Wrong number' })
      .expect(200);
    await book(s, [['refund', -20_000]]);
    await asAdmin('post', `/settlements/${st.id}/retry`).expect(422);
    await book(s, [['earning', 20_000]]);
    await asAdmin('post', `/settlements/${st.id}/retry`).expect(200);
    expect(await balance(s)).toBe(0n);
  });

  it('holds doubtful accounts until an admin releases them once', async () => {
    const s = await fx.store();
    const number = randomPhone();
    await addAccount(s, { accountName: 'Somebody Else', accountNumber: number });
    await book(s, [['earning', 50_000]]);
    const held = must(must(await settle(s)).payout);
    expect(held.underReview).toBe(true);
    const queue = await asAdmin('get', `/payouts?queue=review&payeeId=${s.merchantId}`).expect(200);
    expect((queue.body as { items: AdminPayout[] }).items).toMatchObject([
      { id: held.id, reviewReasons: ['name_mismatch'] },
    ]);
    await asAdmin('post', `/payouts/${held.id}/start`).expect(409);
    await asAdmin('post', `/payouts/${held.id}/release`).expect(200);
    await pay(held.id);
    await book(s, [['earning', 50_000]]);
    expect(must(await settle(s)).payout).toMatchObject({ underReview: false });

    // Another owner's store on the same number is new information.
    const stranger = await fx.store();
    await addAccount(stranger, { accountNumber: number });
    await book(stranger, [['earning', 50_000]]);
    expect(must(await settle(stranger)).payout).toMatchObject({ underReview: true });
    // A second store of the same owner is not.
    const [a, b] = [await fx.store(), await fx.store()];
    await db().merchantStaff.create({
      data: {
        merchantId: b.merchantId,
        userId: a.ownerId,
        displayName: 'Owner',
        rolePreset: 'owner',
        permissions: [],
      },
    });
    const same = randomPhone();
    await addAccount(a, { accountNumber: same });
    await addAccount(b, { accountNumber: same });
    await book(b, [['earning', 50_000]]);
    expect(must(await settle(b)).payout).toMatchObject({ underReview: false });
  });

  it('leaves the ledger balanced', async () => {
    const check = await verifyLedger(db());
    expect(check.unbalancedJournals).toEqual([]);
    expect(check.driftedWallets).toEqual([]);
  });
});

/** Text drawn in a PDF: its compressed streams, with the hex strings decoded. */
function pdfText(pdf: Buffer): string {
  let text = '';
  for (let at = pdf.indexOf('stream\n'); at >= 0; at = pdf.indexOf('stream\n', at + 1)) {
    const end = pdf.indexOf('endstream', at);
    try {
      const page = inflateSync(pdf.subarray(at + 7, end)).toString('latin1');
      for (const line of page.split('\n')) {
        const hex = [...line.matchAll(/<([0-9a-f]+)>/g)].map((m) => m[1]).join('');
        if (hex) text += `${Buffer.from(hex, 'hex').toString('latin1')}\n`;
      }
    } catch {
      // "endstream\n" also matches, and fonts aren't text.
    }
  }
  return text;
}

describe('statement PDF', () => {
  it('lists every order across pages, with names the font cannot draw replaced', async () => {
    const lines = Array.from({ length: 110 }, (_, i) => ({
      label: `EB-${1000 + i}`,
      date: new Date('2026-12-14T17:00:00Z'),
      salesCentavos: 10_000,
      commissionCentavos: -1_500,
      adjustmentsCentavos: 0,
    }));
    const pdf = await renderStatement({
      id: randomUUID(),
      store: { name: 'Aling Niña 🍜', address: 'Butuan City' },
      periodStart: '2026-12-14',
      periodEnd: '2026-12-15',
      orderCount: 110,
      grossCentavos: 1_100_000,
      commissionCentavos: 165_000,
      feesCentavos: 0,
      adjustmentsCentavos: 0,
      netPayableCentavos: 935_000,
      lines,
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(pdf);
    expect(text).toContain('Aling Niña ?');
    expect(text).toContain('9,350.00');
    expect(text).toContain('-1,650.00');
    // 1 AM on the 15th in Manila.
    expect(text).toContain('Dec 15, 2026');
    for (const l of lines) expect(text).toContain(l.label);
    expect(text).toContain('Page 3 of 3');
    expect(text).not.toContain('Page 4');
  });
});
