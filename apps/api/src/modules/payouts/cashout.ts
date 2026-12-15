import {
  addManilaDays,
  type CashoutBlock,
  formatCentavos,
  manilaDateKey,
  manilaWallTimeToUtc,
  type PayoutReviewReason,
  type RequestPayoutInput,
  type RiderWallet,
  startOfManilaDay,
  toManilaParts,
} from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type {
  Payout as PayoutRow,
  PayoutAccount as PayoutAccountRow,
} from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { ownerAccount } from '../ledger/accounts.js';
import { type FinanceSettings, loadFinanceSettings } from '../ledger/settings.js';
import { destinationLabel, lockRider, usableFrom } from './accounts.js';
import { postPayoutRequested } from './service.js';

const BANK_OPENS = '09:00';

/** 9 AM Manila on the next day banks are open, always after today. */
export function nextBusinessDay(now: Date, holidays: readonly string[]): Date {
  const closed = new Set(holidays);
  let day = addManilaDays(now, 1);
  while ([0, 6].includes(toManilaParts(day).dayOfWeek) || closed.has(manilaDateKey(day))) {
    day = addManilaDays(day, 1);
  }
  return manilaWallTimeToUtc(manilaDateKey(day), BANK_OPENS);
}

export const riderWalletRow = (db: Db | Tx, riderId: string) =>
  db.wallet.findUnique({
    where: { ownerType_ownerId_purpose: ownerAccount('rider', riderId) },
    select: { id: true, balanceCentavos: true, heldCentavos: true },
  });

/** Cash still owed from collections past the deadline. Unconfirmed remittances don't count as paid. */
async function overdueCodCentavos(
  db: Db | Tx,
  riderId: string,
  s: FinanceSettings,
  now: Date,
): Promise<bigint> {
  const open = { riderId, remittanceId: null };
  const cutoff = new Date(now.getTime() - s.codOverdueHours * 3_600_000);
  const rider = await db.rider.findUniqueOrThrow({
    where: { id: riderId },
    select: { codBalanceCentavos: true },
  });
  const all = await db.codCollection.aggregate({ where: open, _sum: { amountCentavos: true } });
  const old = await db.codCollection.aggregate({
    where: { ...open, collectedAt: { lt: cutoff } },
    _sum: { amountCentavos: true },
  });
  // A partly covered collection stays open; what was already paid on it lowers only the balance.
  const prepaid = (all._sum.amountCentavos ?? 0n) - rider.codBalanceCentavos;
  const owed = (old._sum.amountCentavos ?? 0n) - (prepaid > 0n ? prepaid : 0n);
  return owed > 0n ? owed : 0n;
}

/** Today's cashouts (Manila day). Failed and cancelled ones don't use up the limits. */
async function usedToday(db: Db | Tx, riderId: string, now: Date) {
  const agg = await db.payout.aggregate({
    where: {
      riderId,
      requestedAt: { gte: startOfManilaDay(now) },
      status: { in: ['pending', 'processing', 'paid'] },
    },
    _sum: { amountCentavos: true },
    _count: true,
  });
  return { amount: agg._sum.amountCentavos ?? 0n, count: agg._count };
}

export async function riderWalletView(
  db: Db,
  riderId: string,
  now = new Date(),
): Promise<RiderWallet> {
  const s = await loadFinanceSettings(db);
  const [wallet, overdue, used] = await Promise.all([
    riderWalletRow(db, riderId),
    overdueCodCentavos(db, riderId, s, now),
    usedToday(db, riderId, now),
  ]);
  const balance = Number(wallet?.balanceCentavos ?? 0n);
  const held = Number(wallet?.heldCentavos ?? 0n);
  const left = Math.max(0, s.riderCashoutMaxPerDay - used.count);
  const max = Math.min(balance - held, s.riderCashoutDailyMaxCentavos - Number(used.amount));
  const blocked = overdue > 0n || left === 0 || max < s.riderCashoutMinCentavos;
  return {
    balanceCentavos: balance,
    heldCentavos: held,
    currency: 'PHP',
    cashoutAvailableCentavos: blocked ? 0 : Math.max(0, max),
    minCashoutCentavos: s.riderCashoutMinCentavos,
    dailyMaxCentavos: s.riderCashoutDailyMaxCentavos,
    cashoutsLeftToday: left,
    overdueCodCentavos: Number(overdue),
  };
}

const nameParts = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);

/** Signs of fraud that a person should look at; they hold the payout instead of refusing it. */
async function reviewReasons(
  tx: Tx,
  riderId: string,
  account: PayoutAccountRow,
): Promise<PayoutReviewReason[]> {
  const reasons: PayoutReviewReason[] = [];
  // Removed accounts count too: passing one number from rider to rider is the pattern to catch.
  const shared = await tx.payoutAccount.count({
    where: {
      accountHash: account.accountHash,
      OR: [{ riderId: null }, { riderId: { not: riderId } }],
    },
  });
  if (shared) reasons.push('shared_account');
  const { user } = await tx.rider.findUniqueOrThrow({
    where: { id: riderId },
    select: { user: { select: { lastName: true } } },
  });
  const surname = nameParts(user.lastName);
  const onAccount = new Set(nameParts(account.accountName));
  if (!surname.length || !surname.every((w) => onAccount.has(w))) reasons.push('name_mismatch');
  return reasons;
}

const refuse = (
  code: 'VALIDATION_FAILED' | 'CONFLICT',
  reason: CashoutBlock,
  message: string,
  details: Record<string, unknown> = {},
) => new AppError(code, message, { reason, ...details });

/** Takes the money out of the rider's wallet at once; ops then sends it. Same key returns the first. */
export async function requestCashout(
  tx: Tx,
  a: { riderId: string; input: RequestPayoutInput; idempotencyKey: string; now?: Date },
): Promise<{ payout: PayoutRow; created: boolean }> {
  const { riderId, input } = a;
  const now = a.now ?? new Date();
  const amount = BigInt(input.amountCentavos);
  const idempotencyKey = `rider:${riderId}:${a.idempotencyKey}`;
  await lockRider(tx, riderId);

  const earlier = await tx.payout.findUnique({ where: { idempotencyKey } });
  if (earlier) {
    if (earlier.amountCentavos === amount && earlier.payoutAccountId === input.payoutAccountId) {
      return { payout: earlier, created: false };
    }
    throw new AppError(
      'IDEMPOTENCY_CONFLICT',
      'This Idempotency-Key was already used for a different cashout',
    );
  }

  const account = await tx.payoutAccount.findFirst({
    where: { id: input.payoutAccountId, riderId, deletedAt: null },
  });
  if (!account) throw new AppError('NOT_FOUND', 'Payout account not found');

  const s = await loadFinanceSettings(tx);
  if (input.amountCentavos < s.riderCashoutMinCentavos) {
    throw refuse('VALIDATION_FAILED', 'below_minimum', 'Below the minimum cashout', {
      minCentavos: s.riderCashoutMinCentavos,
    });
  }
  const usable = usableFrom(account, s);
  if (usable > now) {
    throw refuse('CONFLICT', 'account_cooling', 'This payout account is too new', {
      usableFrom: usable.toISOString(),
    });
  }
  const overdue = await overdueCodCentavos(tx, riderId, s, now);
  if (overdue > 0n) {
    throw refuse('CONFLICT', 'cod_overdue', 'Remit overdue COD cash first', {
      overdueCentavos: Number(overdue),
    });
  }
  const used = await usedToday(tx, riderId, now);
  if (used.count >= s.riderCashoutMaxPerDay) {
    throw refuse('CONFLICT', 'daily_count', 'No more cashouts today', {
      maxPerDay: s.riderCashoutMaxPerDay,
    });
  }
  const leftToday = BigInt(s.riderCashoutDailyMaxCentavos) - used.amount;
  if (amount > leftToday) {
    throw refuse('CONFLICT', 'daily_amount', 'Over the daily cashout limit', {
      leftCentavos: Number(leftToday > 0n ? leftToday : 0n),
    });
  }

  const reasons = await reviewReasons(tx, riderId, account);
  const payout = await tx.payout.create({
    data: {
      payeeType: 'rider',
      riderId,
      amountCentavos: amount,
      method: account.method,
      destinationLabel: destinationLabel(account),
      payoutAccountId: account.id,
      idempotencyKey,
      scheduledFor: account.method === 'bank' ? nextBusinessDay(now, s.bankHolidays) : null,
      reviewReason: reasons.length ? reasons.join(',') : null,
      requestedAt: now,
    },
  });
  await postPayoutRequested(tx, payout, `Cashout of ${formatCentavos(input.amountCentavos)}`);
  return { payout, created: true };
}
