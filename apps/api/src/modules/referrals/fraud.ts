/** Signs that a referrer invited themselves. They hold the reward for an admin; they never reject. */
import type { ReferralFlag } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import type { Referral as ReferralRow } from '../../generated/prisma/client.js';

/** Devices that registered for push or signed in. */
async function devicesOf(tx: Tx, userIds: string[]): Promise<Set<string>> {
  const where = { userId: { in: userIds } };
  const registered = await tx.userDevice.findMany({ where, select: { deviceId: true } });
  const signedIn = await tx.refreshToken.findMany({
    where: { ...where, deviceId: { not: null } },
    select: { deviceId: true },
    distinct: ['deviceId'],
  });
  return new Set([...registered, ...signedIn].flatMap((d) => d.deviceId ?? []));
}

/** Account phones are unique, so look at every number the person or store uses. */
async function phonesOf(tx: Tx, userId: string, merchantId: string | null): Promise<Set<string>> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { phone: true } });
  const addresses = await tx.address.findMany({ where: { userId }, select: { phone: true } });
  const store = merchantId
    ? await tx.merchant.findUnique({ where: { id: merchantId }, select: { phone: true } })
    : null;
  return new Set([user, store, ...addresses].flatMap((x) => x?.phone ?? []));
}

async function payoutHashesOf(
  tx: Tx,
  userId: string,
  merchantId: string | null,
): Promise<Set<string>> {
  const rows = await tx.payoutAccount.findMany({
    // Removed accounts count too.
    where: { OR: [{ rider: { userId } }, ...(merchantId ? [{ merchantId }] : [])] },
    select: { accountHash: true },
  });
  return new Set(rows.map((r) => r.accountHash));
}

const overlap = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

async function referrerActive(tx: Tx, r: ReferralRow): Promise<boolean> {
  const user = await tx.user.findUnique({
    where: { id: r.referrerId },
    select: {
      status: true,
      deletedAt: true,
      rider: { select: { verificationStatus: true } },
    },
  });
  if (user?.status !== 'active' || user.deletedAt) return false;
  if (r.kind === 'rider') return user.rider?.verificationStatus === 'approved';
  if (r.kind !== 'merchant' || !r.referrerMerchantId) return true;
  const store = await tx.merchant.findUnique({
    where: { id: r.referrerMerchantId },
    select: { status: true },
  });
  return store?.status === 'active';
}

export async function referralFlags(tx: Tx, r: ReferralRow): Promise<ReferralFlag[]> {
  const flags: ReferralFlag[] = [];
  const devices = await devicesOf(tx, [r.refereeId]);
  if (overlap(devices, await devicesOf(tx, [r.referrerId]))) flags.push('same_device');

  const others = await tx.referral.findMany({
    where: { referrerId: r.referrerId, refereeId: { not: r.refereeId } },
    select: { refereeId: true },
    distinct: ['refereeId'],
  });
  if (others.length && devices.size) {
    const reused = await devicesOf(
      tx,
      others.map((o) => o.refereeId),
    );
    if (overlap(devices, reused)) flags.push('device_reused');
  }

  const phones = await phonesOf(tx, r.refereeId, r.refereeMerchantId);
  if (overlap(phones, await phonesOf(tx, r.referrerId, r.referrerMerchantId))) {
    flags.push('same_phone');
  }
  if (r.kind !== 'customer') {
    const hashes = await payoutHashesOf(tx, r.refereeId, r.refereeMerchantId);
    if (overlap(hashes, await payoutHashesOf(tx, r.referrerId, r.referrerMerchantId))) {
      flags.push('same_payout_account');
    }
  }
  if (!(await referrerActive(tx, r))) flags.push('referrer_inactive');
  return flags;
}
