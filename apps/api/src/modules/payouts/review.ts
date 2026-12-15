/** Signs of fraud that a person should look at; they hold a payout instead of refusing it. */
import type { PayoutReviewReason } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import type { PayoutAccount as PayoutAccountRow } from '../../generated/prisma/client.js';

const nameParts = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1);

/** Every word of `name` is on the account, in any order. */
function nameOnAccount(name: string, account: PayoutAccountRow): boolean {
  const parts = nameParts(name);
  const onAccount = new Set(nameParts(account.accountName));
  return parts.length > 0 && parts.every((w) => onAccount.has(w));
}

export async function riderReviewReasons(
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
  if (!nameOnAccount(user.lastName, account)) reasons.push('name_mismatch');
  return reasons;
}

/**
 * Stores of one owner may share an account, and it may carry the store's or an owner's name.
 * Reasons an admin already released for this account don't hold it again at every settlement.
 */
export async function merchantReviewReasons(
  tx: Tx,
  merchantId: string,
  account: PayoutAccountRow,
): Promise<PayoutReviewReason[]> {
  const activeOwner = { rolePreset: 'owner', isActive: true } as const;
  const merchant = await tx.merchant.findUniqueOrThrow({
    where: { id: merchantId },
    select: {
      name: true,
      staff: {
        where: activeOwner,
        select: { userId: true, user: { select: { lastName: true } } },
      },
    },
  });
  const owners = new Set(merchant.staff.map((s) => s.userId));
  const others = await tx.payoutAccount.findMany({
    where: {
      accountHash: account.accountHash,
      OR: [{ merchantId: null }, { merchantId: { not: merchantId } }],
    },
    select: {
      rider: { select: { userId: true } },
      merchant: { select: { staff: { where: activeOwner, select: { userId: true } } } },
    },
  });
  const reasons: PayoutReviewReason[] = [];
  const sameOwner = (o: (typeof others)[number]) =>
    o.rider
      ? owners.has(o.rider.userId)
      : (o.merchant?.staff.some((s) => owners.has(s.userId)) ?? false);
  if (!others.every(sameOwner)) reasons.push('shared_account');
  const names = [merchant.name, ...merchant.staff.map((s) => s.user.lastName)];
  if (!names.some((n) => nameOnAccount(n, account))) reasons.push('name_mismatch');
  if (!reasons.length) return reasons;

  const released = await tx.payout.findMany({
    where: { payoutAccountId: account.id, reviewedAt: { not: null }, reviewReason: { not: null } },
    select: { reviewReason: true },
    distinct: ['reviewReason'],
  });
  const approved = new Set(released.flatMap((p) => p.reviewReason?.split(',') ?? []));
  return reasons.filter((r) => !approved.has(r));
}
