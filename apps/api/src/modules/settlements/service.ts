/**
 * Merchant settlements. Each one sweeps the store's ledger entries that no settlement has paid yet
 * and sends their sum as one payout. An entry belongs to at most one settlement (unique index), so
 * nothing is paid twice, and whatever is too small or negative simply waits for the next one.
 *
 * A settlement is `closed` from the start and `paid` once its payout arrives. When the payout
 * fails, the settlement stays closed and gets a new payout: automatically after the store switches
 * to another account, or when an admin retries it.
 */
import {
  type MerchantBalance,
  manilaDateKey,
  type Settlement,
  type SettlementBlock,
  type SettlementItemType,
  type WalletTransactionType,
  type MerchantSettlement,
} from '@ebalangay/shared';
import type { Logger } from 'pino';
import type { Db, Tx } from '../../db.js';
import type {
  Payout as PayoutRow,
  PayoutAccount as PayoutAccountRow,
  Prisma,
  Settlement as SettlementRow,
} from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { allRows } from '../../lib/paging.js';
import { effectiveTrustScore } from '../dispatch/ranking.js';
import { ownerAccount } from '../ledger/accounts.js';
import { journalIdFor } from '../ledger/journal.js';
import { orderClosedKey } from '../ledger/order-postings.js';
import { type FinanceSettings, loadFinanceSettings } from '../ledger/settings.js';
import { dateOfKey } from '../merchants/service.js';
import { destinationLabel, listAccounts, lockPayee, usableFrom } from '../payouts/accounts.js';
import { nextBusinessDay } from '../payouts/cashout.js';
import { merchantReviewReasons } from '../payouts/review.js';
import { postPayoutRequested, toPayout } from '../payouts/service.js';

const HOUR = 3_600_000;
const BATCH_SIZE = 200;
const ITEM_CHUNK = 1000;
/** The job runs hourly; without slack a 24 h interval would drift an hour later every day. */
const SCHEDULE_SLACK = HOUR / 2;
/** Covers entries of transactions still open at the last cutoff, so old history isn't rescanned. */
const LATE_ENTRY_WINDOW = HOUR;
const TX_OPTIONS = { timeout: 60_000 };
const ACTIVE_PAYOUT: PayoutRow['status'][] = ['pending', 'processing', 'paid'];
const NIL_ID = '00000000-0000-0000-0000-000000000000';

const merchantPayee = (id: string) => ({ type: 'merchant', id }) as const;

export const merchantWalletRow = (db: Db | Tx, merchantId: string) =>
  db.wallet.findUnique({
    where: { ownerType_ownerId_purpose: ownerAccount('merchant', merchantId) },
    select: { id: true, balanceCentavos: true },
  });

export const latestPayout = {
  payouts: { orderBy: { id: 'desc' }, take: 1 },
} satisfies Prisma.SettlementInclude;

/** Manila calendar day stored in a date column. */
export const dateColumnKey = (d: Date) => d.toISOString().slice(0, 10);

export const toSettlement = (s: SettlementRow & { payouts: PayoutRow[] }): Settlement => {
  const payeeId = s.merchantId ?? s.riderId;
  if (!payeeId) throw new Error(`Settlement ${s.id} has no payee`);
  const [payout] = s.payouts;
  return {
    id: s.id,
    payeeType: s.payeeType,
    payeeId,
    periodStart: dateColumnKey(s.periodStart),
    periodEnd: dateColumnKey(s.periodEnd),
    orderCount: s.orderCount,
    grossCentavos: Number(s.grossCentavos),
    commissionCentavos: Number(s.commissionCentavos),
    feesCentavos: Number(s.feesCentavos),
    cashCollectedCentavos: Number(s.cashCollectedCentavos),
    adjustmentsCentavos: Number(s.adjustmentsCentavos),
    netPayableCentavos: Number(s.netPayableCentavos),
    status: s.status,
    payout: payout ? toPayout(payout) : null,
    paidAt: s.paidAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  };
};

export interface SettlementBreakdown {
  refunds: bigint;
  protection: bigint;
}

/** Cancellation Protection is the store's adjustment in the order's cancelled journal. */
export const isProtectionEntry = (
  type: string,
  orderId: string | null,
  journalId: string | undefined,
): boolean =>
  type === 'adjustment' &&
  orderId !== null &&
  journalId === journalIdFor(orderClosedKey(orderId, 'cancelled'));

/** Refunds and Cancellation Protection inside each settlement's adjustments. */
export async function settlementBreakdowns(
  db: Db | Tx,
  settlementIds: readonly string[],
): Promise<Map<string, SettlementBreakdown>> {
  const out = new Map<string, SettlementBreakdown>(
    settlementIds.map((id) => [id, { refunds: 0n, protection: 0n }]),
  );
  if (!settlementIds.length) return out;
  const items = await db.settlementItem.findMany({
    where: { settlementId: { in: [...settlementIds] }, type: { in: ['refund', 'adjustment'] } },
    select: {
      settlementId: true,
      type: true,
      orderId: true,
      amountCentavos: true,
      walletTransaction: { select: { journalId: true } },
    },
  });
  for (const i of items) {
    const b = out.get(i.settlementId);
    if (!b) continue;
    if (i.type === 'refund') b.refunds += i.amountCentavos;
    else if (isProtectionEntry(i.type, i.orderId, i.walletTransaction?.journalId)) {
      b.protection += i.amountCentavos;
    }
  }
  return out;
}

export const toMerchantSettlement = (
  s: SettlementRow & { payouts: PayoutRow[] },
  b: SettlementBreakdown | undefined,
): MerchantSettlement => ({
  ...toSettlement(s),
  refundsCentavos: Number(b?.refunds ?? 0n),
  cancellationProtectionCentavos: Number(b?.protection ?? 0n),
});

const itemType = (t: WalletTransactionType): SettlementItemType => {
  if (t === 'earning') return 'order';
  if (t === 'refund' || t === 'commission' || t === 'fee') return t;
  return 'adjustment';
};

interface Due {
  balance: bigint;
  unsettled: bigint;
  entries: Prisma.WalletTransactionWhereInput;
  account: PayoutAccountRow | null;
  intervalHours: number;
  nextAt: Date | null;
  blockedBy: SettlementBlock | null;
}

/** What the store's next settlement would pay, when, and what stands in its way. */
async function nextSettlement(
  db: Db | Tx,
  merchantId: string,
  s: FinanceSettings,
  now: Date,
): Promise<Due> {
  const merchant = await db.merchant.findUniqueOrThrow({
    where: { id: merchantId },
    select: { status: true, trustScore: true, trustScoreOverride: true },
  });
  const wallet = await merchantWalletRow(db, merchantId);
  const last = await db.settlement.findFirst({
    where: { merchantId },
    orderBy: { id: 'desc' },
    select: { cutoffAt: true },
  });
  const entries: Prisma.WalletTransactionWhereInput = {
    walletId: wallet?.id ?? NIL_ID,
    payoutId: null,
    settlementItem: null,
    ...(last?.cutoffAt
      ? { createdAt: { gt: new Date(last.cutoffAt.getTime() - LATE_ENTRY_WINDOW) } }
      : {}),
  };
  const open = await db.walletTransaction.aggregate({
    where: entries,
    _sum: { amountCentavos: true },
    _min: { createdAt: true },
  });
  const accounts = await listAccounts(db, merchantPayee(merchantId));
  const account = accounts.find((a) => a.isDefault) ?? null;

  const unsettled = open._sum.amountCentavos ?? 0n;
  const trusted =
    effectiveTrustScore(merchant.trustScore, merchant.trustScoreOverride) >=
    s.settlementFastTrustMin;
  const intervalHours = trusted
    ? Math.min(s.settlementFastIntervalHours, s.settlementIntervalHours)
    : s.settlementIntervalHours;
  const usable = account ? usableFrom(account, s) : null;

  let blockedBy: SettlementBlock | null = null;
  if (merchant.status === 'suspended') blockedBy = 'store_suspended';
  else if (unsettled < BigInt(s.settlementMinCentavos)) blockedBy = 'below_minimum';
  else if (!usable) blockedBy = 'no_payout_account';
  else if (usable > now) blockedBy = 'account_cooling';

  const since = last?.cutoffAt ?? open._min.createdAt;
  const nextAt =
    since && usable && (!blockedBy || blockedBy === 'account_cooling')
      ? new Date(Math.max(since.getTime() + intervalHours * HOUR, usable.getTime()))
      : null;
  return {
    balance: wallet?.balanceCentavos ?? 0n,
    unsettled,
    entries,
    account,
    intervalHours,
    nextAt,
    blockedBy,
  };
}

export async function merchantBalanceView(
  db: Db | Tx,
  merchantId: string,
  now = new Date(),
): Promise<MerchantBalance> {
  const s = await loadFinanceSettings(db);
  const due = await nextSettlement(db, merchantId, s, now);
  return {
    balanceCentavos: Number(due.balance),
    unsettledCentavos: Number(due.unsettled),
    currency: 'PHP',
    minSettlementCentavos: s.settlementMinCentavos,
    intervalHours: due.intervalHours,
    nextSettlementAt: due.nextAt?.toISOString() ?? null,
    blockedBy: due.blockedBy,
  };
}

/** Posts to the ledger, so call it last. Throws INSUFFICIENT_BALANCE if the store owes money. */
async function createPayout(
  tx: Tx,
  a: {
    settlement: SettlementRow;
    merchantId: string;
    account: PayoutAccountRow;
    attempt: number;
    settings: FinanceSettings;
    now: Date;
  },
): Promise<void> {
  const { settlement, merchantId, account, now } = a;
  const reasons = await merchantReviewReasons(tx, merchantId, account);
  const payout = await tx.payout.create({
    data: {
      payeeType: 'merchant',
      merchantId,
      settlementId: settlement.id,
      amountCentavos: settlement.netPayableCentavos,
      method: account.method,
      destinationLabel: destinationLabel(account),
      payoutAccountId: account.id,
      idempotencyKey: `settlement:${settlement.id}:${a.attempt}`,
      scheduledFor:
        account.method === 'bank' ? nextBusinessDay(now, a.settings.bankHolidays) : null,
      reviewReason: reasons.length ? reasons.join(',') : null,
      requestedAt: now,
    },
  });
  const [from, to] = [settlement.periodStart, settlement.periodEnd].map(dateColumnKey);
  await postPayoutRequested(tx, payout, `Settlement ${from} to ${to}`);
}

/** Settles one store if it is due; null when there is nothing to do yet. */
export async function settleMerchant(
  tx: Tx,
  merchantId: string,
  now = new Date(),
): Promise<SettlementRow | null> {
  await lockPayee(tx, merchantPayee(merchantId));
  const settings = await loadFinanceSettings(tx);
  const due = await nextSettlement(tx, merchantId, settings, now);
  const { account } = due;
  if (due.blockedBy || !account || !due.nextAt) return null;
  if (due.nextAt.getTime() - SCHEDULE_SLACK > now.getTime()) return null;

  // One statement, so a journal is seen whole or not at all. The sums below come from these rows.
  const entries = await tx.walletTransaction.findMany({
    where: due.entries,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      type: true,
      amountCentavos: true,
      orderId: true,
      description: true,
      createdAt: true,
    },
  });
  const sum: Record<SettlementItemType, bigint> = {
    order: 0n,
    refund: 0n,
    adjustment: 0n,
    cod: 0n,
    commission: 0n,
    fee: 0n,
  };
  let net = 0n;
  let first = now;
  const orders = new Set<string | null>();
  for (const e of entries) {
    sum[itemType(e.type)] += e.amountCentavos;
    net += e.amountCentavos;
    if (e.createdAt < first) first = e.createdAt;
    if (e.type === 'earning') orders.add(e.orderId);
  }
  if (net < BigInt(settings.settlementMinCentavos)) return null;

  const settlement = await tx.settlement.create({
    data: {
      payeeType: 'merchant',
      merchantId,
      periodStart: dateOfKey(manilaDateKey(first)),
      periodEnd: dateOfKey(manilaDateKey(now)),
      orderCount: orders.size,
      grossCentavos: sum.order,
      commissionCentavos: -sum.commission,
      feesCentavos: -sum.fee,
      adjustmentsCentavos: sum.refund + sum.adjustment,
      netPayableCentavos: net,
      cutoffAt: now,
      closedAt: now,
      status: 'closed',
    },
  });
  for (let i = 0; i < entries.length; i += ITEM_CHUNK) {
    await tx.settlementItem.createMany({
      data: entries.slice(i, i + ITEM_CHUNK).map((e) => ({
        settlementId: settlement.id,
        orderId: e.orderId,
        type: itemType(e.type),
        amountCentavos: e.amountCentavos,
        description: e.description,
        walletTransactionId: e.id,
      })),
    });
  }
  await createPayout(tx, { settlement, merchantId, account, attempt: 1, settings, now });
  return settlement;
}

/** A new payout, to the current default account, for a settlement whose last one failed. */
export async function retrySettlement(
  tx: Tx,
  settlementId: string,
  now = new Date(),
): Promise<void> {
  const settlement = await tx.settlement.findUnique({ where: { id: settlementId } });
  if (!settlement?.merchantId) throw new AppError('NOT_FOUND', 'Settlement not found');
  const { merchantId } = settlement;
  await lockPayee(tx, merchantPayee(merchantId));
  const payouts = await tx.payout.findMany({ where: { settlementId }, select: { status: true } });
  if (payouts.some((p) => ACTIVE_PAYOUT.includes(p.status))) {
    throw new AppError('CONFLICT', 'This settlement already has a payout');
  }
  const settings = await loadFinanceSettings(tx);
  const account = (await listAccounts(tx, merchantPayee(merchantId))).find((a) => a.isDefault);
  if (!account) throw new AppError('CONFLICT', 'The store has no payout account');
  const usable = usableFrom(account, settings);
  if (usable > now) {
    throw new AppError('CONFLICT', 'The payout account is too new', {
      usableFrom: usable.toISOString(),
    });
  }
  const attempt = payouts.length + 1;
  await createPayout(tx, { settlement, merchantId, account, attempt, settings, now });
}

export interface SettlementRunResult {
  settled: number;
  retried: number;
  failed: number;
}

/** Hourly. A store that fails is logged and tried again next time; the others go on. */
export async function settleMerchants(
  deps: { db: Db; log?: Logger },
  now = new Date(),
): Promise<SettlementRunResult> {
  const { db, log } = deps;
  const result: SettlementRunResult = { settled: 0, retried: 0, failed: 0 };
  const attempt = async (what: object, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      // The store owes more than it earned since; it waits until sales cover it.
      if (err instanceof AppError && err.code === 'INSUFFICIENT_BALANCE') return;
      result.failed++;
      log?.error({ err, ...what }, 'merchant settlement failed');
    }
  };

  const settings = await loadFinanceSettings(db);
  const unpaid = await allRows(BATCH_SIZE, (page) =>
    db.settlement.findMany({
      where: {
        status: 'closed',
        merchant: { status: { not: 'suspended' } },
        payouts: { none: { status: { in: ACTIVE_PAYOUT } } },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        payouts: { orderBy: { id: 'desc' }, take: 1, select: { payoutAccountId: true } },
        merchant: {
          select: { payoutAccounts: { where: { isDefault: true, deletedAt: null } } },
        },
      },
      ...page,
    }),
  );
  for (const s of unpaid) {
    const account = s.merchant?.payoutAccounts[0];
    // The same account would most likely fail again; that takes an admin.
    if (!account || account.id === s.payouts[0]?.payoutAccountId) continue;
    if (usableFrom(account, settings) > now) continue;
    await attempt({ settlementId: s.id }, async () => {
      await db.$transaction((tx) => retrySettlement(tx, s.id, now), TX_OPTIONS);
      result.retried++;
    });
  }

  let after = NIL_ID;
  for (;;) {
    const stores = await db.wallet.findMany({
      where: {
        ownerType: 'merchant',
        purpose: 'main',
        balanceCentavos: { gte: BigInt(settings.settlementMinCentavos) },
        ownerId: { gt: after },
      },
      orderBy: { ownerId: 'asc' },
      take: BATCH_SIZE,
      select: { ownerId: true },
    });
    for (const { ownerId } of stores) {
      await attempt({ merchantId: ownerId }, async () => {
        const done = await db.$transaction((tx) => settleMerchant(tx, ownerId, now), TX_OPTIONS);
        if (done) result.settled++;
      });
    }
    if (stores.length < BATCH_SIZE) break;
    after = stores.at(-1)?.ownerId ?? after;
  }
  if (result.settled || result.retried || result.failed) log?.info(result, 'merchants settled');
  return result;
}
