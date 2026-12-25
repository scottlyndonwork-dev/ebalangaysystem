import {
  type AdTapResult,
  manilaDateKey,
  type PublicAd,
  type publicAdsQuerySchema,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import {
  distanceTo,
  deliversTo,
  loadStores,
  notPaused,
  toSummary,
  zoneAt,
} from '../browse/service.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';
import { type AdRow, adStatus, availableBalance } from './service.js';
import { signAdToken, verifyAdToken } from './token.js';

type AdsQuery = z.output<typeof publicAdsQuerySchema>;

/**
 * Ads for the customer's spot: running, within budget, aimed at their zone (and barangay), from
 * stores that deliver there and are open. One ad per store; higher price per tap first, ties
 * shuffled.
 */
export async function serveAds(
  db: Db,
  secret: string,
  q: AdsQuery,
  now = new Date(),
): Promise<PublicAd[]> {
  const zoneId = await zoneAt(db, q.lat, q.lng);
  if (!zoneId) return [];
  const barangay = q.barangay ?? null;
  const rows = await db.$queryRaw<
    {
      id: string;
      merchant_id: string;
      headline: string | null;
      creative_url: string | null;
      distance: number;
    }[]
  >`
    SELECT x.id, x.merchant_id, x.headline, x.creative_url, x.distance FROM (
      SELECT DISTINCT ON (a.merchant_id) a.id, a.merchant_id, a.headline, a.creative_url,
        a.bid_centavos, ${distanceTo(q.lat, q.lng)} AS distance
      FROM ad_campaigns a JOIN merchants m ON m.id = a.merchant_id
      WHERE a.status = 'active' AND a.placement = ${q.placement}
        AND a.starts_at <= ${now.toISOString()}::timestamptz AND a.ends_at > ${now.toISOString()}::timestamptz
        AND a.spent_centavos + a.bid_centavos <= a.budget_centavos
        AND (${zoneId}::uuid = ANY(a.zone_ids)
          OR (cardinality(a.zone_ids) = 0 AND m.zone_id = ${zoneId}::uuid))
        AND (cardinality(a.barangays) = 0 OR EXISTS (
          SELECT 1 FROM unnest(a.barangays) b WHERE lower(b) = lower(${barangay}::text)))
        AND ${deliversTo(zoneId, q.lat, q.lng)} AND ${notPaused}
      ORDER BY a.merchant_id, a.bid_centavos DESC, random()
    ) x
    ORDER BY x.bid_centavos DESC, random()
    LIMIT ${Prisma.raw(String(q.limit * 2))}`;
  const stores = await loadStores(
    db,
    rows.map((r) => r.merchant_id),
    now,
  );
  const out: PublicAd[] = [];
  for (const r of rows) {
    const m = stores.get(r.merchant_id);
    if (!m) continue;
    const store = toSummary(m, r.distance, now);
    // A tap on a closed store is money spent on nothing.
    if (!store.isOpen) continue;
    out.push({
      token: signAdToken(secret, { campaignId: r.id, zoneId, barangay, now }),
      campaignId: r.id,
      placement: q.placement,
      headline: r.headline,
      imageUrl: r.creative_url ?? m.coverUrl,
      store,
    });
    if (out.length >= q.limit) break;
  }
  return out;
}

/** Views are free: one row per served ad, for the stats. */
export async function recordImpressions(
  db: Db,
  secret: string,
  userId: string | null,
  tokens: readonly string[],
  now = new Date(),
): Promise<number> {
  const claims = tokens.flatMap((t) => verifyAdToken(secret, t, now) ?? []);
  if (!claims.length) return 0;
  const known = new Set(
    (
      await db.adCampaign.findMany({
        where: { id: { in: [...new Set(claims.map((c) => c.c))] } },
        select: { id: true },
      })
    ).map((a) => a.id),
  );
  const { count } = await db.adImpression.createMany({
    data: claims
      .filter((c) => known.has(c.c))
      .map((c) => ({
        campaignId: c.c,
        userId,
        kind: 'impression',
        zoneId: c.z,
        barangay: c.b,
        dedupeKey: `imp:${c.n}`,
      })),
    skipDuplicates: true,
  });
  return count;
}

async function pause(tx: Tx, id: string, reason: 'budget' | 'balance'): Promise<void> {
  await tx.adCampaign.update({ where: { id }, data: { status: 'paused', pausedReason: reason } });
}

/**
 * A tap. The store pays its price per tap once per customer, ad and Manila day; taps by its own
 * staff, repeat taps and taps on an ad that is no longer running are recorded free. An ad whose
 * budget or store balance can't cover the tap is paused.
 */
export async function recordTap(
  db: Db,
  secret: string,
  userId: string,
  token: string,
  now = new Date(),
): Promise<AdTapResult> {
  const c = verifyAdToken(secret, token, now);
  if (!c) throw new AppError('VALIDATION_FAILED', 'This ad is no longer available');
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ad_campaigns WHERE id = ${c.c}::uuid FOR UPDATE`;
    const ad = await tx.adCampaign.findUnique({
      where: { id: c.c },
      include: { merchant: { select: { slug: true } } },
    });
    if (!ad) throw new AppError('NOT_FOUND', 'Ad not found');
    // occurred_at is left to the database clock, which the stats' raw SQL compares against.
    const row = {
      campaignId: ad.id,
      userId,
      kind: 'click',
      zoneId: c.z,
      barangay: c.b,
    };
    const paidKey = `click:${ad.id}:${userId}:${manilaDateKey(now)}`;
    if (await shouldCharge(tx, ad, userId, paidKey, now)) {
      const bid = ad.bidCentavos;
      await tx.adImpression.create({
        data: { ...row, dedupeKey: paidKey, chargedCentavos: bid },
      });
      const amount = Number(bid);
      const entry = { type: 'fee', description: 'Ad tap' } as const;
      await postJournal(tx, {
        key: `ad-tap:${paidKey}`,
        entries: [
          { ...entry, account: ownerAccount('merchant', ad.merchantId), amountCentavos: -amount },
          { ...entry, account: platformAccount(PlatformAccount.REVENUE), amountCentavos: amount },
        ],
      });
      const spent = ad.spentCentavos + bid;
      await tx.adCampaign.update({
        where: { id: ad.id },
        data: {
          spentCentavos: spent,
          // The next tap would go over the budget.
          ...(spent + bid > ad.budgetCentavos ? { status: 'paused', pausedReason: 'budget' } : {}),
        },
      });
    } else {
      await tx.adImpression.createMany({
        data: { ...row, dedupeKey: `click:tok:${c.n}` },
        skipDuplicates: true,
      });
    }
    return { merchantId: ad.merchantId, slug: ad.merchant.slug };
  });
}

async function shouldCharge(
  tx: Tx,
  ad: AdRow,
  userId: string,
  paidKey: string,
  now: Date,
): Promise<boolean> {
  if (adStatus(ad, now) !== 'active' || ad.startsAt > now) return false;
  const staff = await tx.merchantStaff.findUnique({
    where: { merchantId_userId: { merchantId: ad.merchantId, userId } },
    select: { isActive: true },
  });
  if (staff?.isActive) return false;
  if (await tx.adImpression.findUnique({ where: { dedupeKey: paidKey }, select: { id: true } })) {
    return false;
  }
  if (ad.spentCentavos + ad.bidCentavos > ad.budgetCentavos) {
    await pause(tx, ad.id, 'budget');
    return false;
  }
  if ((await availableBalance(tx, ad.merchantId)) < Number(ad.bidCentavos)) {
    await pause(tx, ad.id, 'balance');
    return false;
  }
  return true;
}
