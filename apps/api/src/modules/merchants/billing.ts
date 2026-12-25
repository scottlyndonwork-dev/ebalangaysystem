/**
 * Plan billing: each paid plan period gets one invoice, charged in advance from the store's
 * balance (ledger type `fee`). When the balance is short the plan turns past_due and the invoice
 * stays open; the hourly run retries it until sales cover it. Free plans are never invoiced.
 */
import {
  formatCentavos,
  type MerchantBilling,
  type MerchantInvoice,
  type InvoiceStatus,
  SocketEvent,
  toManilaParts,
} from '@ebalangay/shared';
import type { Logger } from 'pino';
import type { Db, Tx } from '../../db.js';
import type { Invoice } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';
import { financeStaffUserIds } from '../payouts/service.js';
import { nextRunAfter } from '../subscriptions/run.js';

export const BILLING_BATCH_SIZE = 100;
const LIVE = ['trialing', 'active', 'past_due'];

export interface BillingRunResult {
  invoiced: number;
  paid: number;
  pastDue: number;
}

export const invoiceKey = (invoiceId: string) => `invoice:${invoiceId}`;

/** INV-YYYY-000001: the Manila year it was issued and a number that is never reused. */
async function nextInvoiceNumber(tx: Tx, now: Date): Promise<string> {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('invoice_number_seq') AS n`;
  return `INV-${toManilaParts(now).year}-${String(row?.n ?? 0).padStart(6, '0')}`;
}

type SubRow = {
  id: string;
  merchantId: string;
  status: string;
  priceCentavos: bigint;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAt: Date | null;
};

/** Paid subscriptions whose period ended, or whose current period has no invoice yet. */
async function subscriptionsToRenew(db: Db, now: Date, after: string) {
  return db.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM subscriptions s
    WHERE s.merchant_id IS NOT NULL AND s.price_centavos > 0
      AND s.status = ANY(${LIVE}::text[]) AND s.id > ${after}::uuid
      AND (s.current_period_end <= ${now}::timestamptz
        OR (s.status <> 'trialing' AND NOT EXISTS (
          SELECT 1 FROM invoices i
          WHERE i.subscription_id = s.id AND i.period_start = s.current_period_start)))
    ORDER BY s.id
    LIMIT ${BILLING_BATCH_SIZE}`;
}

/** Moves an ended period forward (skipping any missed while the worker was down) and invoices it. */
async function renewOne(tx: Tx, id: string, now: Date): Promise<boolean> {
  const [sub] = await tx.$queryRaw<SubRow[]>`
    SELECT id, merchant_id AS "merchantId", status, price_centavos AS "priceCentavos",
           current_period_start AS "currentPeriodStart", current_period_end AS "currentPeriodEnd",
           cancel_at AS "cancelAt"
    FROM subscriptions
    WHERE id = ${id}::uuid AND status = ANY(${LIVE}::text[]) AND price_centavos > 0
    FOR UPDATE SKIP LOCKED`;
  if (!sub) return false;

  let { currentPeriodStart: start, currentPeriodEnd: end, status } = sub;
  if (end <= now) {
    if (sub.cancelAt && sub.cancelAt <= end) {
      await tx.subscription.update({ where: { id }, data: { status: 'cancelled' } });
      return false;
    }
    while (end <= now) {
      start = end;
      end = nextRunAfter(end, 'monthly');
    }
    // A trial that ended becomes a paid period.
    if (status === 'trialing') status = 'active';
    await tx.subscription.update({
      where: { id },
      data: { currentPeriodStart: start, currentPeriodEnd: end, status },
    });
  }
  if (status === 'trialing') return false;

  const existing = await tx.invoice.findUnique({
    where: { subscriptionId_periodStart: { subscriptionId: id, periodStart: start } },
    select: { id: true },
  });
  if (existing) return false;
  await tx.invoice.create({
    data: {
      number: await nextInvoiceNumber(tx, now),
      subscriptionId: id,
      merchantId: sub.merchantId,
      amountCentavos: sub.priceCentavos,
      status: 'open',
      dueAt: start,
      periodStart: start,
      periodEnd: end,
    },
  });
  return true;
}

/** Charges one open invoice. Throws INSUFFICIENT_BALANCE when the store's balance is short. */
async function chargeOne(tx: Tx, id: string, now: Date): Promise<boolean> {
  const [inv] = await tx.$queryRaw<
    {
      id: string;
      number: string;
      merchantId: string;
      subscriptionId: string | null;
      amount: bigint;
    }[]
  >`
    SELECT id, number, merchant_id AS "merchantId", subscription_id AS "subscriptionId",
           amount_centavos AS amount
    FROM invoices WHERE id = ${id}::uuid AND status = 'open' AND merchant_id IS NOT NULL
    FOR UPDATE SKIP LOCKED`;
  if (!inv) return false;
  const amount = Number(inv.amount);
  const entry = { type: 'fee', description: `Plan invoice ${inv.number}` } as const;
  await postJournal(tx, {
    key: invoiceKey(inv.id),
    entries: [
      { ...entry, account: ownerAccount('merchant', inv.merchantId), amountCentavos: -amount },
      { ...entry, account: platformAccount(PlatformAccount.REVENUE), amountCentavos: amount },
    ],
  });
  await tx.invoice.update({ where: { id }, data: { status: 'paid', paidAt: now } });
  if (inv.subscriptionId) {
    const stillOpen = await tx.invoice.count({
      where: { subscriptionId: inv.subscriptionId, status: 'open' },
    });
    if (!stillOpen) {
      await tx.subscription.updateMany({
        where: { id: inv.subscriptionId, status: 'past_due' },
        data: { status: 'active' },
      });
    }
  }
  return true;
}

/** True when the plan just turned past_due; finance staff are told once per invoice. */
async function markPastDue(tx: Tx, invoiceId: string): Promise<boolean> {
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: { merchant: { select: { name: true } } },
  });
  if (!inv?.merchantId || inv.status !== 'open') return false;
  const turned = inv.subscriptionId
    ? await tx.subscription.updateMany({
        where: { id: inv.subscriptionId, status: { in: ['trialing', 'active'] } },
        data: { status: 'past_due' },
      })
    : { count: 0 };
  if (!turned.count) return false;
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'invoice',
    aggregateId: inv.id,
    version: 1,
    data: {},
    rooms: [],
    push: {
      userIds: await financeStaffUserIds(tx, inv.merchantId),
      titleKey: 'notifications:planPastDue.title',
      bodyKey: 'notifications:planPastDue.body',
      params: {
        store: inv.merchant?.name ?? '',
        number: inv.number,
        amount: formatCentavos(Number(inv.amountCentavos)),
      },
      category: 'wallet',
      app: 'merchant',
      dedupeKey: `invoice-past-due:${inv.id}`,
    },
  });
  return true;
}

/** Hourly: opens invoices for paid periods that started, then charges every open invoice. */
export async function billMerchantPlans(
  deps: { db: Db; log?: Logger },
  now = new Date(),
): Promise<BillingRunResult> {
  const { db, log } = deps;
  const result: BillingRunResult = { invoiced: 0, paid: 0, pastDue: 0 };

  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const subs = await subscriptionsToRenew(db, now, after);
    for (const s of subs) {
      try {
        if (await db.$transaction((tx) => renewOne(tx, s.id, now))) result.invoiced++;
      } catch (err) {
        log?.error({ err, subscriptionId: s.id }, 'plan renewal failed');
      }
    }
    if (subs.length < BILLING_BATCH_SIZE) break;
    after = subs[subs.length - 1]?.id ?? after;
  }

  after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const open = await db.invoice.findMany({
      where: { status: 'open', dueAt: { lte: now }, merchantId: { not: null }, id: { gt: after } },
      orderBy: { id: 'asc' },
      take: BILLING_BATCH_SIZE,
      select: { id: true },
    });
    for (const { id } of open) {
      try {
        if (await db.$transaction((tx) => chargeOne(tx, id, now))) result.paid++;
      } catch (err) {
        if (err instanceof AppError && err.code === 'INSUFFICIENT_BALANCE') {
          if (await db.$transaction((tx) => markPastDue(tx, id))) result.pastDue++;
        } else {
          log?.error({ err, invoiceId: id }, 'invoice charge failed');
        }
      }
    }
    if (open.length < BILLING_BATCH_SIZE) break;
    after = open[open.length - 1]?.id ?? after;
  }

  if (result.invoiced || result.paid || result.pastDue) log?.info(result, 'plan billing run');
  return result;
}

// ------------------------------------------------------------------ views

export const toMerchantInvoice = (
  i: Invoice & { subscription: { plan: string } | null },
): MerchantInvoice => ({
  id: i.id,
  number: i.number,
  plan: i.subscription?.plan ?? null,
  amountCentavos: Number(i.amountCentavos),
  status: i.status as InvoiceStatus,
  periodStart: i.periodStart?.toISOString() ?? null,
  periodEnd: i.periodEnd?.toISOString() ?? null,
  dueAt: i.dueAt.toISOString(),
  paidAt: i.paidAt?.toISOString() ?? null,
  createdAt: i.createdAt.toISOString(),
});

export async function merchantBilling(tx: Tx, merchantId: string): Promise<MerchantBilling> {
  const s = await tx.subscription.findFirst({
    where: { merchantId, status: { in: LIVE } },
    orderBy: { id: 'desc' },
  });
  const due = await tx.invoice.aggregate({
    where: { merchantId, status: 'open' },
    _sum: { amountCentavos: true },
  });
  return {
    plan: s
      ? {
          code: s.plan,
          status: s.status as 'trialing' | 'active' | 'past_due',
          priceCentavos: Number(s.priceCentavos),
          periodStart: s.currentPeriodStart.toISOString(),
          renewsAt: s.priceCentavos > 0n ? s.currentPeriodEnd.toISOString() : null,
        }
      : null,
    amountDueCentavos: Number(due._sum.amountCentavos ?? 0n),
  };
}
