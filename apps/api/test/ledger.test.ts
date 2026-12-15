import { randomUUID } from 'node:crypto';
import type { Cart, Order } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type LedgerAccount,
  ownerAccount,
  PlatformAccount,
  platformAccount,
} from '../src/modules/ledger/accounts.js';
import { type JournalEntry, journalIdFor, postJournal } from '../src/modules/ledger/journal.js';
import { checkLedger, verifyLedger } from '../src/modules/ledger/verify.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.8.8.8';

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

const cash = platformAccount(PlatformAccount.CASH_CLEARING);
const entry = (
  account: LedgerAccount,
  amountCentavos: number,
  type: JournalEntry['type'] = 'adjustment',
): JournalEntry => ({ account, amountCentavos, type, description: 'test' });
/** `amount` into the account, out of platform cash. */
const move = (account: LedgerAccount, amount: number) => [
  entry(account, amount),
  entry(cash, -amount),
];
const post = (key: string, entries: JournalEntry[]) =>
  db().$transaction((tx) => postJournal(tx, { key, entries }));
const walletOf = (a: LedgerAccount) =>
  db().wallet.findUnique({ where: { ownerType_ownerId_purpose: a } });
const newRider = () => ownerAccount('rider', randomUUID());
const newKey = () => `test:${randomUUID()}`;

describe('postJournal', () => {
  it('creates wallets, moves balances and records each line', async () => {
    const merchant = ownerAccount('merchant', randomUUID());
    const key = newKey();
    // Debit listed first: balance_after must still never go below zero.
    const r = await post(key, [
      entry(merchant, -1_000, 'commission'),
      entry(merchant, 10_000, 'earning'),
      entry(merchant, 0, 'tip'),
      entry(platformAccount(PlatformAccount.REVENUE), 1_000, 'commission'),
      entry(cash, -10_000, 'earning'),
    ]);
    expect(r).toEqual({ journalId: journalIdFor(key), posted: true });
    const w = must(await walletOf(merchant));
    expect(w).toMatchObject({ balanceCentavos: 9_000n, allowNegative: false, version: 1 });
    const lines = await db().walletTransaction.findMany({
      where: { walletId: w.id },
      orderBy: { idempotencyKey: 'asc' },
    });
    expect(lines.map((l) => [l.type, l.amountCentavos, l.balanceAfterCentavos])).toEqual([
      ['earning', 10_000n, 10_000n],
      ['commission', -1_000n, 9_000n],
    ]);
  });

  it('posts a key once, also when retried at the same time', async () => {
    const rider = newRider();
    const key = newKey();
    const results = await Promise.all([1, 2, 3, 4].map(() => post(key, move(rider, 5_000))));
    expect(results.filter((r) => r.posted)).toHaveLength(1);
    expect((await post(key, move(rider, 5_000))).posted).toBe(false);
    expect(must(await walletOf(rider)).balanceCentavos).toBe(5_000n);
  });

  it('rejects a reused key with other entries', async () => {
    const rider = newRider();
    const key = newKey();
    await post(key, move(rider, 5_000));
    for (const other of [move(rider, 6_000), move(newRider(), 5_000)]) {
      await expect(post(key, other)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    }
  });

  it('rejects unbalanced and fractional journals; all-zero ones do nothing', async () => {
    const rider = newRider();
    const lopsided = [entry(rider, 100), entry(cash, -99)];
    await expect(post(newKey(), lopsided)).rejects.toThrow(/unbalanced/);
    await expect(post(newKey(), move(rider, 0.5))).rejects.toThrow(/Invalid centavos/);
    expect((await post(newKey(), move(rider, 0))).posted).toBe(false);
    expect(await walletOf(rider)).toBeNull();
  });

  it('never overdraws a user wallet, even with parallel debits', async () => {
    const rider = newRider();
    await post(newKey(), move(rider, 10_000));
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => post(newKey(), move(rider, -6_000))),
    );
    const failed = results.filter((r) => r.status === 'rejected');
    expect(failed).toHaveLength(2);
    for (const f of failed) expect(f.reason).toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
    expect(must(await walletOf(rider)).balanceCentavos).toBe(4_000n);
  });

  it('keeps held money out of reach', async () => {
    const rider = newRider();
    await post(newKey(), move(rider, 10_000));
    await db().wallet.update({
      where: { ownerType_ownerId_purpose: rider },
      data: { heldCentavos: 7_000n },
    });
    await expect(post(newKey(), move(rider, -4_000))).rejects.toMatchObject({
      code: 'INSUFFICIENT_BALANCE',
      details: { availableCentavos: 3_000 },
    });
    expect((await post(newKey(), move(rider, -3_000))).posted).toBe(true);
  });

  it('does not deadlock when journals touch the same new wallets in opposite order', async () => {
    const [a, b] = [newRider(), newRider()];
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => {
        const e = [entry(a, 100), entry(b, 100), entry(cash, -200)];
        return post(newKey(), i % 2 ? e : e.reverse());
      }),
    );
    expect(must(await walletOf(a)).balanceCentavos).toBe(800n);
    expect(must(await walletOf(b)).balanceCentavos).toBe(800n);
  });

  it('leaves nothing behind when the transaction rolls back', async () => {
    const rider = newRider();
    const key = newKey();
    await expect(
      db().$transaction(async (tx) => {
        await postJournal(tx, { key, entries: move(rider, 100) });
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect((await post(key, move(rider, 100))).posted).toBe(true);
  });
});

describe('verifyLedger', () => {
  it('holds after everything above and spots a tampered balance', async () => {
    expect(await verifyLedger(db())).toEqual({
      ok: true,
      unbalancedJournals: [],
      driftedWallets: [],
    });
    const rider = newRider();
    await post(newKey(), move(rider, 100));
    const rollback = new Error('rollback');
    await expect(
      db().$transaction(async (tx) => {
        const w = await tx.wallet.update({
          where: { ownerType_ownerId_purpose: rider },
          data: { balanceCentavos: 999n },
        });
        expect((await verifyLedger(tx)).driftedWallets).toEqual([
          { walletId: w.id, cachedCentavos: 999, ledgerCentavos: 100 },
        ]);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });
});

describe('nightly ledger check', () => {
  it('alerts ops when a balance is off, and only then', async () => {
    const alerts = () =>
      db().outboxEvent.findMany({ where: { event: 'admin.ledger_alert' }, orderBy: { id: 'asc' } });
    const before = (await alerts()).length;
    expect((await checkLedger({ db: db() })).ok).toBe(true);
    expect(await alerts()).toHaveLength(before);

    const rider = newRider();
    await post(newKey(), move(rider, 100));
    const set = (balanceCentavos: bigint) =>
      db().wallet.update({
        where: { ownerType_ownerId_purpose: rider },
        data: { balanceCentavos },
      });
    await set(999n);
    try {
      expect((await checkLedger({ db: db() })).driftedWallets).toHaveLength(1);
    } finally {
      await set(100n);
    }
    const sent = await alerts();
    expect(sent).toHaveLength(before + 1);
    expect(sent.at(-1)).toMatchObject({
      rooms: ['admin'],
      payload: { data: { unbalancedJournals: 0, driftedWallets: 1 } },
    });
  });
});

describe('commission rates', () => {
  const call = (method: 'get' | 'put' | 'delete', path: string, token: string) =>
    api()[method](`/v1/admin${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(token));
  // Rules are global: start clean and leave none behind for other test files.
  const clearRule = () => db().commissionRule.deleteMany({ where: { businessType: 'supplier' } });
  let admin: string;
  beforeAll(async () => {
    admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
    await clearRule();
  });
  afterAll(async () => {
    await clearRule();
  });

  async function commissionOnNewOrder(s: Awaited<ReturnType<typeof fx.store>>) {
    const p = await fx.product(s.merchantId, { price: 40_000 });
    const c = await fx.customer();
    const cart = await api()
      .post('/v1/carts/items')
      .set(bearer(c.token))
      .send({ merchantId: s.merchantId, productId: p.id, quantity: 1 })
      .expect(200);
    const res = await api()
      .post('/v1/orders')
      .set(bearer(c.token))
      .set('Idempotency-Key', randomUUID())
      .send({ cartId: (cart.body as Cart).id, addressId: c.addressId, paymentMethod: 'cod' })
      .expect(201);
    const o = await db().order.findUniqueOrThrow({ where: { id: (res.body as Order).id } });
    return Number(o.commissionCentavos);
  }

  it('store rate wins over store type, which wins over the default', async () => {
    const s = await fx.store({ businessType: 'supplier' });
    const rule = '/commission/rules/supplier';
    const own = `/merchants/${s.merchantId}/commission`;

    expect(await commissionOnNewOrder(s)).toBe(4_000); // default 10%
    await call('put', rule, admin).send({ commissionBps: 500 }).expect(200);
    expect(await commissionOnNewOrder(s)).toBe(2_000);
    const overview = await call('get', '/commission', admin).expect(200);
    expect((overview.body as { rules: unknown[] }).rules).toContainEqual(
      expect.objectContaining({ businessType: 'supplier', commissionBps: 500 }),
    );
    const set = await call('put', own, admin).send({ commissionBps: 0 }).expect(200);
    expect(set.body).toMatchObject({ commissionBps: 0 });
    expect(await commissionOnNewOrder(s)).toBe(0);
    await call('put', own, admin).send({ commissionBps: null }).expect(200);
    expect(await commissionOnNewOrder(s)).toBe(2_000);
    await call('delete', rule, admin).expect(204);
    await call('delete', rule, admin).expect(404);
    expect(await commissionOnNewOrder(s)).toBe(4_000);

    const audit = await db().auditLog.findMany({
      where: { merchantId: s.merchantId, action: 'merchant.commission.set' },
      orderBy: { id: 'asc' },
    });
    expect(audit.map((a) => a.metadata)).toEqual([
      { from: null, to: 0 },
      { from: 0, to: null },
    ]);
  });

  it('is admin-only and validates input', async () => {
    const s = await fx.store();
    const own = `/merchants/${s.merchantId}/commission`;
    await call('put', own, s.owner).send({ commissionBps: 0 }).expect(403);
    await call('get', '/commission', s.owner).expect(403);
    await call('put', own, admin).send({ commissionBps: 10_001 }).expect(400);
    await call('put', own, admin).send({ commissionBps: 12.5 }).expect(400);
    await call('put', '/commission/rules/casino', admin).send({ commissionBps: 1 }).expect(400);
    await call('put', `/merchants/${randomUUID()}/commission`, admin)
      .send({ commissionBps: 1 })
      .expect(404);
  });
});
