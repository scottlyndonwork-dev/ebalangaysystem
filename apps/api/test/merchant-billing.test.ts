import { randomUUID } from 'node:crypto';
import type { MerchantBilling, MerchantInvoice } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownerAccount, PlatformAccount, platformAccount } from '../src/modules/ledger/accounts.js';
import { journalIdFor, postJournal } from '../src/modules/ledger/journal.js';
import { billMerchantPlans, invoiceKey } from '../src/modules/merchants/billing.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';
import { pdfText } from './pdf-text.js';

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
const fx = fixtures(() => ctx);
type Store = Awaited<ReturnType<typeof fx.store>>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PRICE = 49_900;
const db = () => ctx.app.db;
const get = (s: Store, path: string, token = s.owner) =>
  request(ctx.app.server).get(`${s.base}${path}`).set(bearer(token));
const run = (now: Date) => billMerchantPlans({ db: db() }, now);

const credit = (s: Store, amount: number) =>
  db().$transaction((tx) =>
    postJournal(tx, {
      key: `test:${randomUUID()}`,
      entries: [
        {
          account: ownerAccount('merchant', s.merchantId),
          amountCentavos: amount,
          type: 'earning',
          description: 'Sale',
        },
        {
          account: platformAccount(PlatformAccount.VARIANCE),
          amountCentavos: -amount,
          type: 'adjustment',
          description: 'Test',
        },
      ],
    }),
  );
const balance = async (s: Store) =>
  (
    await db().wallet.findFirst({
      where: { ownerType: 'merchant', ownerId: s.merchantId, purpose: 'main' },
    })
  )?.balanceCentavos ?? 0n;

/** Test-only paid plan: no real paid plan exists until pricing is decided. */
const subscribe = (
  s: Store,
  o: { start: Date; end: Date; status?: string; price?: number; cancelAt?: Date },
) =>
  db().subscription.create({
    data: {
      merchantId: s.merchantId,
      plan: o.price === 0 ? 'free' : 'test_paid',
      status: o.status ?? 'active',
      priceCentavos: BigInt(o.price ?? PRICE),
      currentPeriodStart: o.start,
      currentPeriodEnd: o.end,
      cancelAt: o.cancelAt ?? null,
    },
  });
const invoicesOf = (s: Store) =>
  db().invoice.findMany({ where: { merchantId: s.merchantId }, orderBy: { id: 'asc' } });

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

describe('plan billing', () => {
  it('invoices each paid period once and charges it from the balance', async () => {
    const s = await fx.store();
    await credit(s, 100_000);
    const now = new Date();
    const ended = new Date(now.getTime() - DAY);
    const sub = await subscribe(s, { start: new Date(ended.getTime() - 30 * DAY), end: ended });
    const free = await fx.store();
    await subscribe(free, { start: ended, end: new Date('2099-12-31T00:00:00Z'), price: 0 });

    await run(now);
    const all = await invoicesOf(s);
    expect(all).toHaveLength(1);
    const inv = must(all[0]);
    const periodEnd = must(inv.periodEnd);
    expect(inv).toMatchObject({
      status: 'paid',
      amountCentavos: BigInt(PRICE),
      subscriptionId: sub.id,
      periodStart: ended,
      dueAt: ended,
    });
    expect(inv.number).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(periodEnd.getTime()).toBeGreaterThan(now.getTime());
    expect(await balance(s)).toBe(100_000n - BigInt(PRICE));
    const fee = must(
      await db().walletTransaction.findFirst({
        where: {
          journalId: journalIdFor(invoiceKey(inv.id)),
          wallet: { ownerType: 'merchant', ownerId: s.merchantId },
        },
      }),
    );
    expect(fee).toMatchObject({ type: 'fee', amountCentavos: BigInt(-PRICE) });
    expect(await invoicesOf(free)).toHaveLength(0);

    // Running again changes nothing.
    await run(now);
    expect(await invoicesOf(s)).toHaveLength(1);
    expect(await balance(s)).toBe(100_000n - BigInt(PRICE));

    const billing = (await get(s, '/billing').expect(200)).body as MerchantBilling;
    expect(billing).toEqual({
      plan: {
        code: 'test_paid',
        status: 'active',
        priceCentavos: PRICE,
        periodStart: ended.toISOString(),
        renewsAt: periodEnd.toISOString(),
      },
      amountDueCentavos: 0,
    });
    const freeBilling = (await get(free, '/billing').expect(200)).body as MerchantBilling;
    expect(freeBilling.plan).toMatchObject({ code: 'free', renewsAt: null });

    const list = (await get(s, '/invoices').expect(200)).body as { items: MerchantInvoice[] };
    expect(list.items).toEqual([
      expect.objectContaining({
        id: inv.id,
        number: inv.number,
        plan: 'test_paid',
        status: 'paid',
      }),
    ]);
    expect((await get(s, '/invoices?status=open').expect(200)).body.items).toHaveLength(0);

    const link = await get(s, `/invoices/${inv.id}/pdf`).expect(200);
    const key = `merchants/${s.merchantId}/invoices/${inv.id}-paid.pdf`;
    expect(link.body.url).toContain(key);
    const text = pdfText(must(await ctx.storage.get('private', key)));
    expect(text).toContain(inv.number);
    expect(text).toContain('Paid:');
    expect(text).toContain('499.00');

    await get(s, '/invoices', s.kitchen).expect(403);
    await get(s, '/billing', s.kitchen).expect(403);
    await get(free, `/invoices/${inv.id}/pdf`).expect(404);
    expect((await get(free, '/invoices').expect(200)).body.items).toHaveLength(0);

    // The next period gets its own invoice.
    await run(new Date(periodEnd.getTime() + HOUR));
    const both = await invoicesOf(s);
    expect(both).toHaveLength(2);
    expect(both[1]).toMatchObject({ status: 'paid', periodStart: inv.periodEnd });
    expect(await balance(s)).toBe(100_000n - 2n * BigInt(PRICE));
  });

  it('turns the plan past_due when the balance is short and charges once sales cover it', async () => {
    const s = await fx.store();
    const now = new Date();
    const ended = new Date(now.getTime() - HOUR);
    const sub = await subscribe(s, { start: new Date(ended.getTime() - 30 * DAY), end: ended });

    await run(now);
    const inv = must((await invoicesOf(s))[0]);
    expect(inv.status).toBe('open');
    expect((await db().subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      'past_due',
    );
    const pushes = () => db().outboxEvent.findMany({ where: { aggregateId: inv.id } });
    const event = must((await pushes())[0]);
    expect(event.push).toMatchObject({
      app: 'merchant',
      userIds: [s.ownerId],
      titleKey: 'notifications:planPastDue.title',
    });
    expect(await balance(s)).toBe(0n);

    // Retried, still short: no second invoice or notice.
    await run(new Date(now.getTime() + HOUR));
    expect(await invoicesOf(s)).toHaveLength(1);
    expect(await pushes()).toHaveLength(1);
    const billing = (await get(s, '/billing').expect(200)).body as MerchantBilling;
    expect(billing).toMatchObject({ plan: { status: 'past_due' }, amountDueCentavos: PRICE });
    const open = await get(s, `/invoices/${inv.id}/pdf`).expect(200);
    expect(open.body.url).toContain(`${inv.id}-open.pdf`);

    await credit(s, 60_000);
    await run(new Date(now.getTime() + 2 * HOUR));
    expect((await invoicesOf(s))[0]).toMatchObject({ status: 'paid' });
    expect((await db().subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      'active',
    );
    expect(await balance(s)).toBe(BigInt(60_000 - PRICE));
    // Paid now, so the PDF is made again.
    const paid = await get(s, `/invoices/${inv.id}/pdf`).expect(200);
    expect(paid.body.url).toContain(`${inv.id}-paid.pdf`);
  });

  it('starts charging when a trial ends and stops at a planned cancellation', async () => {
    const s = await fx.store();
    await credit(s, 100_000);
    const now = new Date();
    const trialEnd = new Date(now.getTime() + 13 * DAY);
    const sub = await subscribe(s, {
      start: new Date(now.getTime() - DAY),
      end: trialEnd,
      status: 'trialing',
    });
    await run(now);
    expect(await invoicesOf(s)).toHaveLength(0);

    await run(new Date(trialEnd.getTime() + HOUR));
    const inv = must((await invoicesOf(s))[0]);
    expect(inv).toMatchObject({ status: 'paid', periodStart: trialEnd });
    const renewed = await db().subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(renewed.status).toBe('active');

    await db().subscription.update({
      where: { id: sub.id },
      data: { cancelAt: renewed.currentPeriodEnd },
    });
    await run(new Date(renewed.currentPeriodEnd.getTime() + HOUR));
    expect(await invoicesOf(s)).toHaveLength(1);
    expect((await db().subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      'cancelled',
    );
  });
});
