/**
 * Payout life cycle, shared by every payee and sender:
 *   pending -> processing (claimed, being sent) -> paid | failed
 *   pending -> cancelled | failed
 * Requesting moves the money from the payee's wallet to payouts_clearing; paying it moves it out of
 * the platform's cash, and cancelling or failing puts it back. An automatic sender (PayMongo) would
 * drive the same start/complete/fail calls that ops make by hand today.
 */
import {
  type AdminPayout,
  formatCentavos,
  MerchantPermission,
  type Payout,
  type PayoutMethod,
  type PayoutReviewReason,
  SocketEvent,
} from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import type { Payout as PayoutRow, PayoutStatus } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import {
  type LedgerAccount,
  ownerAccount,
  PlatformAccount,
  platformAccount,
} from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';

const isHeld = (p: PayoutRow) =>
  p.status === 'pending' && p.reviewReason !== null && p.reviewedAt === null;

function payeeId(p: PayoutRow): string {
  const id = p.payeeType === 'rider' ? p.riderId : p.merchantId;
  if (!id) throw new Error(`Payout ${p.id} has no payee`);
  return id;
}

export const toPayout = (p: PayoutRow): Payout => ({
  id: p.id,
  payeeType: p.payeeType,
  payeeId: payeeId(p),
  settlementId: p.settlementId,
  amountCentavos: Number(p.amountCentavos),
  status: p.status,
  method: p.method as PayoutMethod,
  destinationLabel: p.destinationLabel,
  providerReference: p.providerRef,
  failureReason: p.failureReason,
  scheduledFor: p.scheduledFor?.toISOString() ?? null,
  underReview: isHeld(p),
  requestedAt: p.requestedAt.toISOString(),
  paidAt: p.paidAt?.toISOString() ?? null,
});

export const toAdminPayout = (p: PayoutRow): AdminPayout => ({
  ...toPayout(p),
  provider: p.provider,
  reviewReasons: (p.reviewReason?.split(',') ?? []) as PayoutReviewReason[],
  reviewedById: p.reviewedById,
  reviewedAt: p.reviewedAt?.toISOString() ?? null,
});

const clearing = platformAccount(PlatformAccount.PAYOUTS_CLEARING);

async function move(
  tx: Tx,
  p: PayoutRow,
  step: 'requested' | 'paid' | 'returned',
  from: LedgerAccount,
  to: LedgerAccount,
  description: string,
): Promise<void> {
  const amount = Number(p.amountCentavos);
  await postJournal(tx, {
    key: `payout:${p.id}:${step}`,
    payoutId: p.id,
    entries: [
      { account: from, amountCentavos: -amount, type: 'payout', description },
      { account: to, amountCentavos: amount, type: 'payout', description },
    ],
  });
}

const payeeAccount = (p: PayoutRow) => ownerAccount(p.payeeType, payeeId(p));

/** Throws INSUFFICIENT_BALANCE when the payee doesn't have it. */
export const postPayoutRequested = (tx: Tx, p: PayoutRow, description: string) =>
  move(tx, p, 'requested', payeeAccount(p), clearing, description);

/** The payout, row-locked and in one of `allowed`. */
async function locked(tx: Tx, id: string, allowed: PayoutStatus[]): Promise<PayoutRow> {
  await tx.$queryRaw`SELECT id FROM payouts WHERE id = ${id}::uuid FOR UPDATE`;
  const p = await tx.payout.findUnique({ where: { id } });
  if (!p) throw new AppError('NOT_FOUND', 'Payout not found');
  if (!allowed.includes(p.status)) {
    throw new AppError('CONFLICT', `This payout is ${p.status}`, { status: p.status });
  }
  return p;
}

/** Owners and staff who may see the store's money. */
export async function financeStaffUserIds(tx: Tx, merchantId: string): Promise<string[]> {
  const staff = await tx.merchantStaff.findMany({
    where: {
      merchantId,
      isActive: true,
      OR: [{ rolePreset: 'owner' }, { permissions: { has: MerchantPermission.FINANCE_VIEW } }],
    },
    select: { userId: true },
  });
  return staff.map((s) => s.userId);
}

async function notifyPayee(
  tx: Tx,
  p: PayoutRow,
  outcome: 'Paid' | 'Failed',
  params: Record<string, string>,
): Promise<void> {
  const amount = formatCentavos(Number(p.amountCentavos));
  let to: { userIds: string[]; key: string; app: 'rider' | 'merchant'; store?: string };
  if (p.payeeType === 'rider') {
    const { userId } = await tx.rider.findUniqueOrThrow({
      where: { id: payeeId(p) },
      select: { userId: true },
    });
    to = { userIds: [userId], key: `payout${outcome}`, app: 'rider' };
  } else {
    const { name } = await tx.merchant.findUniqueOrThrow({
      where: { id: payeeId(p) },
      select: { name: true },
    });
    const userIds = await financeStaffUserIds(tx, payeeId(p));
    to = { userIds, key: `settlement${outcome}`, app: 'merchant', store: name };
  }
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'payout',
    aggregateId: p.id,
    version: 1,
    data: {},
    rooms: [],
    push: {
      userIds: to.userIds,
      titleKey: `notifications:${to.key}.title`,
      bodyKey: `notifications:${to.key}.body`,
      params: { amount, ...params, ...(to.store ? { store: to.store } : {}) },
      category: 'wallet',
      app: to.app,
      dedupeKey: `payout:${p.id}`,
    },
  });
}

/** An admin checked a held payout and lets it go out. */
export async function releasePayout(
  tx: Tx,
  id: string,
  adminId: string,
  now = new Date(),
): Promise<PayoutRow> {
  const p = await locked(tx, id, ['pending']);
  if (!isHeld(p)) throw new AppError('CONFLICT', 'This payout is not held for review');
  return tx.payout.update({ where: { id }, data: { reviewedById: adminId, reviewedAt: now } });
}

/** Claims a payout before sending it, so it can't be sent twice or cancelled meanwhile. */
export async function startPayout(tx: Tx, id: string, now = new Date()): Promise<PayoutRow> {
  const p = await locked(tx, id, ['pending']);
  if (isHeld(p)) throw new AppError('CONFLICT', 'This payout is held for review');
  if (p.scheduledFor && p.scheduledFor > now) {
    throw new AppError('CONFLICT', 'This payout is scheduled for later', {
      scheduledFor: p.scheduledFor.toISOString(),
    });
  }
  return tx.payout.update({ where: { id }, data: { status: 'processing' } });
}

/** The money arrived. One reference settles one payout (unique index: P2002 when reused). */
export async function completePayout(
  tx: Tx,
  id: string,
  reference: string,
  now = new Date(),
): Promise<PayoutRow> {
  await locked(tx, id, ['processing']);
  const p = await tx.payout.update({
    where: { id },
    data: { status: 'paid', providerRef: reference, paidAt: now },
  });
  if (p.settlementId) {
    await tx.settlement.update({
      where: { id: p.settlementId },
      data: { status: 'paid', paidAt: now },
    });
  }
  await notifyPayee(tx, p, 'Paid', { destination: p.destinationLabel, reference });
  await move(
    tx,
    p,
    'paid',
    clearing,
    platformAccount(PlatformAccount.CASH_CLEARING),
    `Sent to ${p.destinationLabel}`,
  );
  return p;
}

/** Rejected, or the transfer didn't go through: the money goes back to the payee. */
export async function failPayout(tx: Tx, id: string, reason: string): Promise<PayoutRow> {
  await locked(tx, id, ['pending', 'processing']);
  const p = await tx.payout.update({
    where: { id },
    data: { status: 'failed', failureReason: reason },
  });
  await notifyPayee(tx, p, 'Failed', { reason });
  await move(tx, p, 'returned', clearing, payeeAccount(p), 'Payout not sent');
  return p;
}

/** The rider changed their mind before anyone started sending it. */
export async function cancelRiderPayout(tx: Tx, riderId: string, id: string): Promise<PayoutRow> {
  const own = await tx.payout.findFirst({ where: { id, riderId }, select: { id: true } });
  if (!own) throw new AppError('NOT_FOUND', 'Payout not found');
  await locked(tx, id, ['pending']);
  const p = await tx.payout.update({ where: { id }, data: { status: 'cancelled' } });
  await move(tx, p, 'returned', clearing, payeeAccount(p), 'Cashout cancelled');
  return p;
}
