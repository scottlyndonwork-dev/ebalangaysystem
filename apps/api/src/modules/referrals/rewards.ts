/** Every few minutes: pays referrals whose new member reached the target, or holds them for an admin. */
import { formatCentavos, SocketEvent } from '@ebalangay/shared';
import type { Logger } from 'pino';
import type { Db, Tx } from '../../db.js';
import { Prisma, type Referral as ReferralRow } from '../../generated/prisma/client.js';
import { writeEvent } from '../../lib/outbox.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';
import { referralFlags } from './fraud.js';
import { loadReferralSettings, type ReferralSettings, termsOf } from './settings.js';

const BATCH = 200;
const NIL = '00000000-0000-0000-0000-000000000000';

/** Pending referrals whose new member has enough delivered orders. */
function reached(db: Db | Tx, s: ReferralSettings, where: Prisma.Sql) {
  return db.$queryRaw<{ id: string }[]>`
    SELECT r.id FROM referrals r
    WHERE r.status = 'pending' AND ${where} AND (
      (r.kind = 'customer' AND (
        SELECT count(*) FROM orders o
        WHERE o.customer_id = r.referee_id AND o.status = 'delivered' AND o.type <> 'pos'
      ) >= ${s.referralCustomerOrders}::int)
      OR (r.kind = 'rider' AND (
        SELECT count(*) FROM orders o JOIN riders d ON d.id = o.rider_id
        WHERE d.user_id = r.referee_id AND o.status = 'delivered'
      ) >= ${s.referralRiderDeliveries}::int)
      -- A store can't reach the target by ordering from itself.
      OR (r.kind = 'merchant' AND (
        SELECT count(*) FROM orders o
        WHERE o.merchant_id = r.referee_merchant_id AND o.status = 'delivered' AND o.type <> 'pos'
          AND NOT EXISTS (SELECT 1 FROM merchant_staff ms
            WHERE ms.merchant_id = o.merchant_id AND ms.user_id = o.customer_id)
      ) >= ${s.referralMerchantOrders}::int)
    )
    ORDER BY r.id LIMIT ${BATCH}::int`;
}

async function creditPoints(tx: Tx, userId: string, points: number, text: string, now: Date) {
  if (points <= 0) return;
  const account = await tx.pointsAccount.upsert({
    where: { userId },
    update: {
      balance: { increment: points },
      lifetimeEarned: { increment: points },
      lastActivityAt: now,
    },
    create: { userId, balance: points, lifetimeEarned: points, lastActivityAt: now },
  });
  await tx.pointsTransaction.create({
    data: {
      accountId: account.id,
      type: 'earn',
      points,
      balanceAfter: account.balance,
      description: text,
      createdAt: now,
    },
  });
}

async function announce(tx: Tx, r: ReferralRow, points: number, centavos: number, now: Date) {
  const cash = r.kind !== 'customer';
  const key = cash ? 'referralCash' : 'referralPoints';
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'referral',
    aggregateId: r.id,
    version: 0,
    data: {},
    rooms: [],
    push: {
      userIds: cash ? [r.referrerId] : [r.referrerId, r.refereeId],
      titleKey: `notifications:${key}.title`,
      bodyKey: `notifications:${key}.body`,
      params: cash ? { amount: formatCentavos(centavos) } : { points },
      category: 'wallet',
      app: r.kind === 'rider' ? 'rider' : cash ? 'merchant' : 'customer',
      dedupeKey: `referral:${r.id}:rewarded`,
    },
    occurredAt: now,
  });
}

async function payOne(
  tx: Tx,
  id: string,
  s: ReferralSettings,
  now: Date,
): Promise<'rewarded' | 'held' | null> {
  await tx.$queryRaw`SELECT id FROM referrals WHERE id = ${id}::uuid FOR UPDATE`;
  const r = await tx.referral.findUnique({ where: { id } });
  if (r?.status !== 'pending') return null;
  const qualifiedAt = r.qualifiedAt ?? now;
  // An admin's approval settles it, whatever the checks say.
  const flagReasons = r.reviewedAt ? [] : await referralFlags(tx, r);
  if (flagReasons.length) {
    await tx.referral.update({
      where: { id },
      data: { status: 'review', flagReasons, qualifiedAt },
    });
    return 'held';
  }

  const { points, centavos } = termsOf(r.kind as 'customer' | 'rider' | 'merchant', s);
  await tx.referral.update({
    where: { id },
    data: {
      status: 'rewarded',
      qualifiedAt,
      rewardedAt: now,
      rewardPoints: points,
      rewardCentavos: BigInt(centavos),
    },
  });
  await announce(tx, r, points, centavos, now);
  if (r.kind === 'customer') {
    // Always in one order, so two referrals between the same people can't deadlock.
    for (const userId of [r.referrerId, r.refereeId].sort()) {
      const text = userId === r.referrerId ? 'You invited a friend' : 'Welcome gift from a friend';
      await creditPoints(tx, userId, points, text, now);
    }
    return 'rewarded';
  }
  const payee =
    r.kind === 'rider'
      ? ownerAccount(
          'rider',
          (await tx.rider.findUniqueOrThrow({ where: { userId: r.referrerId } })).id,
        )
      : ownerAccount('merchant', r.referrerMerchantId ?? '');
  const entry = { type: 'bonus', description: 'Referral reward' } as const;
  await postJournal(tx, {
    key: `referral:${id}`,
    entries: [
      { ...entry, account: payee, amountCentavos: centavos },
      {
        ...entry,
        account: platformAccount(PlatformAccount.PROMO_EXPENSE),
        amountCentavos: -centavos,
      },
    ],
  });
  return 'rewarded';
}

export interface ReferralRunResult {
  rewarded: number;
  held: number;
  failed: number;
}

export async function payReferrals(
  deps: { db: Db; log?: Logger },
  now = new Date(),
): Promise<ReferralRunResult> {
  const { db, log } = deps;
  const s = await loadReferralSettings(db);
  const out: ReferralRunResult = { rewarded: 0, held: 0, failed: 0 };
  let after = NIL;
  for (;;) {
    const rows = await reached(db, s, Prisma.sql`r.id > ${after}::uuid`);
    for (const { id } of rows) {
      try {
        const result = await db.$transaction((tx) => payOne(tx, id, s, now));
        if (result) out[result]++;
      } catch (err) {
        // One bad referral must not stop the rest; the next run tries it again.
        log?.error({ err, referralId: id }, 'referral reward failed');
        out.failed++;
      }
    }
    if (rows.length < BATCH) return out;
    after = rows.at(-1)?.id ?? after;
  }
}
