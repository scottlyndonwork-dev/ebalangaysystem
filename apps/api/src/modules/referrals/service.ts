import { randomInt } from 'node:crypto';
import type { Referral, ReferralKind, ReferralOverview } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { isUniqueViolation } from '../orders/place.js';
import { CODE_ALPHABET } from '../orders/service.js';
import { loadReferralSettings, termsOf } from './settings.js';

/** Who shares or enters a code. For a store, `userId` is its owner. */
export interface ReferralParty {
  kind: ReferralKind;
  userId: string;
  merchantId: string | null;
}

const CODE_LENGTH = 8;
/** A random referral code; callers store it in a unique column and retry on a clash. */
export const newReferralCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(
    '',
  );

const refereeKey = (p: ReferralParty) => `${p.kind}:${p.merchantId ?? p.userId}`;

/** The party's code, made on first use. Customers and riders share one per account. */
async function codeOf(db: Db, p: ReferralParty): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = p.merchantId
      ? await db.merchant.findUnique({
          where: { id: p.merchantId },
          select: { referralCode: true },
        })
      : await db.user.findUnique({ where: { id: p.userId }, select: { referralCode: true } });
    if (!row) throw new AppError('NOT_FOUND', 'Not found');
    if (row.referralCode) return row.referralCode;
    const data = { referralCode: newReferralCode() };
    try {
      // Only fills an empty code: two first visits at once end up with the same one.
      if (p.merchantId) {
        await db.merchant.updateMany({ where: { id: p.merchantId, referralCode: null }, data });
      } else {
        await db.user.updateMany({ where: { id: p.userId, referralCode: null }, data });
      }
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error('could not create a unique referral code');
}

const madeBy = (p: ReferralParty): Prisma.ReferralWhereInput =>
  p.merchantId
    ? { kind: p.kind, referrerMerchantId: p.merchantId }
    : { kind: p.kind, referrerId: p.userId };

export async function referralOverview(db: Db, p: ReferralParty): Promise<ReferralOverview> {
  const terms = termsOf(p.kind, await loadReferralSettings(db));
  const code = await codeOf(db, p);
  const groups = await db.referral.groupBy({ by: ['status'], where: madeBy(p), _count: true });
  const count = (...statuses: string[]) =>
    groups.filter((g) => statuses.includes(g.status)).reduce((n, g) => n + g._count, 0);
  return {
    kind: p.kind,
    code,
    rewardPoints: terms.points,
    rewardCentavos: terms.centavos,
    ordersNeeded: terms.ordersNeeded,
    pendingCount: count('pending', 'review'),
    rewardedCount: count('rewarded'),
    wasReferred: (await db.referral.count({ where: { refereeKey: refereeKey(p) } })) > 0,
  };
}

/** The store's first active owner: the person behind a store's referrals. */
export async function ownerOf(db: Db | Tx, merchantId: string): Promise<string> {
  const owner = await db.merchantStaff.findFirst({
    where: { merchantId, rolePreset: 'owner', isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { userId: true },
  });
  if (!owner) throw new AppError('CONFLICT', 'This store has no owner');
  return owner.userId;
}

const badCode = () => new AppError('NOT_FOUND', 'No one has this code');

async function findReferrer(tx: Tx, kind: ReferralKind, code: string): Promise<ReferralParty> {
  if (kind === 'merchant') {
    const m = await tx.merchant.findUnique({
      where: { referralCode: code },
      select: { id: true, status: true },
    });
    if (m?.status !== 'active') throw badCode();
    return { kind, userId: await ownerOf(tx, m.id), merchantId: m.id };
  }
  const u = await tx.user.findUnique({
    where: { referralCode: code },
    select: {
      id: true,
      status: true,
      deletedAt: true,
      rider: { select: { verificationStatus: true } },
    },
  });
  if (u?.status !== 'active' || u.deletedAt) throw badCode();
  if (kind === 'rider' && u.rider?.verificationStatus !== 'approved') throw badCode();
  return { kind, userId: u.id, merchantId: null };
}

/** Codes are for newcomers: nothing delivered yet, and (customers) a recent account. */
async function assertNew(tx: Tx, p: ReferralParty): Promise<void> {
  const who =
    p.kind === 'merchant'
      ? { merchantId: p.merchantId ?? '' }
      : p.kind === 'rider'
        ? { rider: { userId: p.userId } }
        : { customerId: p.userId };
  let late = (await tx.order.count({ where: { ...who, status: 'delivered' } })) > 0;
  if (!late && p.kind === 'customer') {
    const { referralApplyDays } = await loadReferralSettings(tx);
    const u = await tx.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { createdAt: true },
    });
    late = u.createdAt.getTime() < Date.now() - referralApplyDays * 86_400_000;
  }
  if (late) throw new AppError('CONFLICT', 'Referral codes are only for new members');
}

export async function applyReferral(db: Db, p: ReferralParty, code: string): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      const referrer = await findReferrer(tx, p.kind, code);
      const sameStore = p.merchantId !== null && p.merchantId === referrer.merchantId;
      const ownsReferrer =
        referrer.merchantId !== null &&
        (await tx.merchantStaff.count({
          where: { merchantId: referrer.merchantId, userId: p.userId, rolePreset: 'owner' },
        })) > 0;
      if (sameStore || ownsReferrer || p.userId === referrer.userId) {
        throw new AppError('VALIDATION_FAILED', 'You cannot use your own code', { field: 'code' });
      }
      const swapped = await tx.referral.count({
        where: { refereeKey: refereeKey(referrer), ...madeBy(p) },
      });
      if (swapped) {
        throw new AppError('VALIDATION_FAILED', 'You invited the owner of this code', {
          field: 'code',
        });
      }
      await assertNew(tx, p);
      await tx.referral.create({
        data: {
          kind: p.kind,
          code,
          referrerId: referrer.userId,
          referrerMerchantId: referrer.merchantId,
          refereeId: p.userId,
          refereeMerchantId: p.merchantId,
          refereeKey: refereeKey(p),
        },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError('CONFLICT', 'You already used a referral code');
    throw err;
  }
}

export const referralInclude = {
  referrer: { select: { firstName: true, lastName: true } },
  referee: { select: { firstName: true, lastName: true } },
  referrerMerchant: { select: { name: true } },
  refereeMerchant: { select: { name: true } },
} satisfies Prisma.ReferralInclude;
type ReferralWithNames = Prisma.ReferralGetPayload<{ include: typeof referralInclude }>;

const shortName = (u: { firstName: string; lastName: string }) =>
  [u.firstName, u.lastName ? `${u.lastName.charAt(0)}.` : ''].filter(Boolean).join(' ') || 'Member';

export async function listReferrals(
  db: Db,
  p: ReferralParty,
  q: { cursor?: string; limit: number },
): Promise<{ items: Referral[]; nextCursor: string | null }> {
  const rows: ReferralWithNames[] = await db.referral.findMany({
    where: { ...madeBy(p), ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: q.limit + 1,
    include: referralInclude,
  });
  const page = rows.slice(0, q.limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      kind: r.kind as ReferralKind,
      name: r.refereeMerchant?.name ?? shortName(r.referee),
      status: r.status === 'review' ? 'pending' : (r.status as Referral['status']),
      createdAt: r.createdAt.toISOString(),
      rewardedAt: r.rewardedAt?.toISOString() ?? null,
    })),
    nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
  };
}
