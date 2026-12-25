import {
  AD_CONVERSION_HOURS,
  type AdCampaign,
  type AdCampaignFields,
  adCampaignIssues,
  type AdCampaignStatus,
  type AdDay,
  type AdOptions,
  type AdPausedReason,
  type AdPerformance,
  type AdPlacement,
  type AdStats,
  addManilaDays,
  type createAdCampaignInputSchema,
  MAX_AD_DAYS,
  manilaDateKey,
  startOfManilaDay,
  type UpdateAdCampaignInput,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { loadSettings } from '../../lib/settings.js';
import type { Storage } from '../../lib/storage.js';
import { assertOwnUploads } from '../../lib/upload.js';

export type AdRow = Prisma.AdCampaignGetPayload<object>;

/** platform_settings, snake_case keys. */
const adSettingsSchema = z.object({
  /** Lowest price per tap a store may set. */
  adMinBidCentavos: z.number().int().positive(),
  adMinBudgetCentavos: z.number().int().positive(),
});
export type AdSettings = z.infer<typeof adSettingsSchema>;
export const DEFAULT_AD_SETTINGS: AdSettings = {
  adMinBidCentavos: 500,
  adMinBudgetCentavos: 10_000,
};
export const loadAdSettings = (db: Db | Tx) =>
  loadSettings(db, adSettingsSchema, DEFAULT_AD_SETTINGS);

/** Drafts, running and paused ads a store may have at once. */
export const MAX_OPEN_ADS = 20;
const OPEN: AdCampaignStatus[] = ['draft', 'active', 'paused'];

export const adCreativePrefix = (merchantId: string) => `merchants/${merchantId}/ads`;

/** The status by the clock: a running or paused ad past its end shows as ended. */
export function adStatus(a: AdRow, now = new Date()): AdCampaignStatus {
  const s = a.status as AdCampaignStatus;
  if ((s === 'active' || s === 'paused') && a.endsAt <= now) return 'ended';
  return s;
}

export function adStatusWhere(
  status: AdCampaignStatus | undefined,
  now = new Date(),
): Prisma.AdCampaignWhereInput {
  switch (status) {
    case 'active':
    case 'paused':
      return { status, endsAt: { gt: now } };
    case 'ended':
      return {
        OR: [{ status: 'ended' }, { status: { in: ['active', 'paused'] }, endsAt: { lte: now } }],
      };
    case undefined:
      return {};
    default:
      return { status };
  }
}

export const NO_AD_STATS: AdStats = {
  impressions: 0,
  taps: 0,
  paidTaps: 0,
  orders: 0,
  spentCentavos: 0,
  costPerOrderCentavos: null,
};

const costPerOrder = (spent: number, orders: number) =>
  orders > 0 ? Math.round(spent / orders) : null;

interface CountRow {
  impressions: bigint;
  taps: bigint;
  paid: bigint;
  orders: bigint;
  spent: bigint;
}
const COUNTS = Prisma.sql`
  COUNT(*) FILTER (WHERE i.kind = 'impression') AS impressions,
  COUNT(*) FILTER (WHERE i.kind = 'click') AS taps,
  COUNT(*) FILTER (WHERE i.kind = 'click' AND i.charged_centavos > 0) AS paid,
  COUNT(*) FILTER (WHERE i.kind = 'conversion' AND o.status IS DISTINCT FROM 'cancelled') AS orders,
  COALESCE(SUM(i.charged_centavos), 0) AS spent`;

/** Views, taps and orders per ad. Spend comes from the campaign row, which taps keep exact. */
export async function adStats(db: Db | Tx, rows: AdRow[]): Promise<Map<string, AdStats>> {
  if (!rows.length) return new Map();
  const counts = await db.$queryRaw<(CountRow & { id: string })[]>`
    SELECT i.campaign_id AS id, ${COUNTS}
    FROM ad_impressions i
    LEFT JOIN orders o ON o.id = i.order_id
    WHERE i.campaign_id IN (${Prisma.join(rows.map((r) => Prisma.sql`${r.id}::uuid`))})
    GROUP BY i.campaign_id`;
  const byId = new Map(counts.map((c) => [c.id, c]));
  return new Map(
    rows.map((r) => {
      const c = byId.get(r.id);
      const spent = Number(r.spentCentavos);
      const orders = Number(c?.orders ?? 0);
      return [
        r.id,
        {
          impressions: Number(c?.impressions ?? 0),
          taps: Number(c?.taps ?? 0),
          paidTaps: Number(c?.paid ?? 0),
          orders,
          spentCentavos: spent,
          costPerOrderCentavos: costPerOrder(spent, orders),
        },
      ];
    }),
  );
}

export const toAdCampaign = (a: AdRow, stats: AdStats = NO_AD_STATS, now = new Date()) =>
  ({
    id: a.id,
    merchantId: a.merchantId,
    name: a.name,
    headline: a.headline,
    creativeUrl: a.creativeUrl,
    placement: a.placement as AdPlacement,
    budgetCentavos: Number(a.budgetCentavos),
    bidCentavos: Number(a.bidCentavos),
    zoneIds: a.zoneIds,
    barangays: a.barangays,
    status: adStatus(a, now),
    pausedReason: adStatus(a, now) === 'paused' ? (a.pausedReason as AdPausedReason | null) : null,
    adminNote: a.adminNote,
    startsAt: a.startsAt.toISOString(),
    endsAt: a.endsAt.toISOString(),
    createdAt: a.createdAt.toISOString(),
    stats,
  }) satisfies AdCampaign;

export async function presentAds(db: Db | Tx, rows: AdRow[]): Promise<AdCampaign[]> {
  const stats = await adStats(db, rows);
  return rows.map((a) => toAdCampaign(a, stats.get(a.id)));
}

export async function loadAd(tx: Db | Tx, merchantId: string, id: string): Promise<AdRow> {
  const a = await tx.adCampaign.findFirst({ where: { id, merchantId } });
  if (!a) throw new AppError('NOT_FOUND', 'Ad not found');
  return a;
}

export async function oneAd(tx: Tx, merchantId: string, id: string): Promise<AdCampaign> {
  const [a] = await presentAds(tx, [await loadAd(tx, merchantId, id)]);
  if (!a) throw new Error('unreachable');
  return a;
}

const lockAd = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM ad_campaigns WHERE id = ${id}::uuid FOR UPDATE`;

/** What the store can spend on taps: its main wallet less held money. */
export async function availableBalance(db: Db | Tx, merchantId: string): Promise<number> {
  const w = await db.wallet.findFirst({
    where: { ownerType: 'merchant', ownerId: merchantId, purpose: 'main' },
    select: { balanceCentavos: true, heldCentavos: true },
  });
  return w ? Number(w.balanceCentavos - w.heldCentavos) : 0;
}

// ------------------------------------------------------------------ editor

/** Active zones with the barangay names known inside them (stores and delivery addresses). */
export async function adOptions(
  tx: Tx,
  merchantId: string,
  canSeeBalance: boolean,
): Promise<AdOptions> {
  const settings = await loadAdSettings(tx);
  const store = await tx.merchant.findUniqueOrThrow({
    where: { id: merchantId },
    select: { zoneId: true },
  });
  const zones = await tx.zone.findMany({
    where: { isActive: true },
    select: { id: true, name: true, city: true, boundaryGeojson: true },
    orderBy: [{ city: 'asc' }, { name: 'asc' }],
  });
  const names = zones.length
    ? await tx.$queryRaw<{ zone_id: string; barangay: string }[]>`
        SELECT DISTINCT zone_id, barangay FROM (
          SELECT m.zone_id, initcap(trim(m.barangay)) AS barangay
          FROM merchants m WHERE m.zone_id IS NOT NULL AND trim(m.barangay) <> ''
          UNION ALL
          SELECT z.id, initcap(trim(a.barangay))
          FROM addresses a JOIN zones z ON z.is_active AND ST_Covers(z.polygon, a.location)
          WHERE a.deleted_at IS NULL AND a.location IS NOT NULL AND trim(a.barangay) <> ''
        ) b
        ORDER BY barangay`
    : [];
  const byZone = new Map<string, string[]>();
  for (const n of names) byZone.set(n.zone_id, [...(byZone.get(n.zone_id) ?? []), n.barangay]);
  return {
    minBidCentavos: settings.adMinBidCentavos,
    minBudgetCentavos: settings.adMinBudgetCentavos,
    balanceCentavos: canSeeBalance ? await availableBalance(tx, merchantId) : null,
    ownZoneId: store.zoneId,
    zones: zones.map((z) => ({
      id: z.id,
      name: z.name,
      city: z.city,
      boundary: z.boundaryGeojson,
      barangays: byZone.get(z.id) ?? [],
    })),
  };
}

const fail = (field: string, message: string): never => {
  throw new AppError('VALIDATION_FAILED', message, { field });
};

interface Merged {
  placement: string;
  budgetCentavos: number;
  bidCentavos: number;
  startsAt: string;
  endsAt: string;
}

async function checkFields(
  tx: Tx,
  v: Merged,
  input: Partial<AdCampaignFields>,
  settings: AdSettings,
): Promise<void> {
  const [issue] = adCampaignIssues(v as AdCampaignFields);
  if (issue) fail(issue.path, issue.message);
  if (v.bidCentavos < settings.adMinBidCentavos) {
    fail('bidCentavos', 'The price per tap is below the minimum');
  }
  if (v.budgetCentavos < settings.adMinBudgetCentavos) {
    fail('budgetCentavos', 'The budget is below the minimum');
  }
  if (input.zoneIds?.length) {
    const found = await tx.zone.count({ where: { id: { in: input.zoneIds }, isActive: true } });
    if (found !== input.zoneIds.length) fail('zoneIds', 'Some areas are not served');
  }
}

async function creativeUrlOf(
  storage: Storage,
  merchantId: string,
  key: string | null,
): Promise<string | null> {
  if (key === null) return null;
  await assertOwnUploads(storage, 'public', adCreativePrefix(merchantId), [key]);
  return storage.publicUrl(key);
}

export interface AdDeps {
  storage: Storage;
}

export async function createAd(
  tx: Tx,
  req: FastifyRequest,
  deps: AdDeps,
  a: { merchantId: string; input: z.output<typeof createAdCampaignInputSchema>; userId: string },
): Promise<AdRow> {
  const { merchantId, input } = a;
  const now = new Date();
  const settings = await loadAdSettings(tx);
  await checkFields(tx, input, input, settings);
  if (Date.parse(input.endsAt) <= now.getTime()) fail('endsAt', 'The ad would already be over');
  // Serialises creates per store so the cap holds.
  await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId}::uuid FOR UPDATE`;
  const open = await tx.adCampaign.count({
    where: { merchantId, status: { in: OPEN }, endsAt: { gt: now } },
  });
  if (open >= MAX_OPEN_ADS) {
    throw new AppError('CONFLICT', 'End some ads before adding more', { max: MAX_OPEN_ADS });
  }
  const ad = await tx.adCampaign.create({
    data: {
      merchantId,
      name: input.name,
      headline: input.headline,
      creativeUrl: await creativeUrlOf(deps.storage, merchantId, input.creativeFileKey),
      placement: input.placement,
      budgetCentavos: BigInt(input.budgetCentavos),
      bidCentavos: BigInt(input.bidCentavos),
      zoneIds: input.zoneIds,
      barangays: input.barangays,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      createdById: a.userId,
    },
  });
  await writeAudit(tx, req, {
    action: 'ad.create',
    targetType: 'ad_campaign',
    targetId: ad.id,
    merchantId,
    metadata: auditOf(ad),
  });
  return ad;
}
const auditOf = (a: AdRow) => ({
  placement: a.placement,
  budgetCentavos: Number(a.budgetCentavos),
  bidCentavos: Number(a.bidCentavos),
  zones: a.zoneIds.length,
  barangays: a.barangays.length,
  startsAt: a.startsAt.toISOString(),
  endsAt: a.endsAt.toISOString(),
});

/** A draft can change anything; once launched, not the placement nor a start that has passed. */
export async function updateAd(
  tx: Tx,
  req: FastifyRequest,
  deps: AdDeps,
  a: { merchantId: string; id: string; input: UpdateAdCampaignInput },
): Promise<void> {
  const { merchantId, id, input } = a;
  const now = new Date();
  await lockAd(tx, id);
  const ad = await loadAd(tx, merchantId, id);
  const status = adStatus(ad, now);
  if (status === 'ended' || status === 'stopped') throw new AppError('CONFLICT', 'This ad is over');
  const launched = status !== 'draft';
  if (launched && input.placement !== undefined && input.placement !== ad.placement) {
    throw new AppError('CONFLICT', 'The placement cannot change once the ad has run', {
      field: 'placement',
    });
  }
  if (
    launched &&
    input.startsAt !== undefined &&
    ad.startsAt <= now &&
    Date.parse(input.startsAt) !== ad.startsAt.getTime()
  ) {
    throw new AppError('CONFLICT', 'The ad has already started', { field: 'startsAt' });
  }
  const merged: Merged = {
    placement: input.placement ?? ad.placement,
    budgetCentavos: input.budgetCentavos ?? Number(ad.budgetCentavos),
    bidCentavos: input.bidCentavos ?? Number(ad.bidCentavos),
    startsAt: input.startsAt ?? ad.startsAt.toISOString(),
    endsAt: input.endsAt ?? ad.endsAt.toISOString(),
  };
  await checkFields(tx, merged, input, await loadAdSettings(tx));
  if (Date.parse(merged.endsAt) <= now.getTime()) fail('endsAt', 'Use "End" to stop an ad');
  if (input.startsAt !== undefined && ad.startsAt > now) {
    if (Date.parse(input.startsAt) < now.getTime() - 60_000)
      fail('startsAt', 'The start is in the past');
  }
  if (merged.budgetCentavos < Number(ad.spentCentavos)) {
    fail('budgetCentavos', 'The budget is less than what the ad has spent');
  }
  const updated = await tx.adCampaign.update({
    where: { id },
    data: {
      name: input.name,
      headline: input.headline,
      ...(input.creativeFileKey !== undefined
        ? { creativeUrl: await creativeUrlOf(deps.storage, merchantId, input.creativeFileKey) }
        : {}),
      placement: input.placement,
      budgetCentavos: input.budgetCentavos === undefined ? undefined : BigInt(input.budgetCentavos),
      bidCentavos: input.bidCentavos === undefined ? undefined : BigInt(input.bidCentavos),
      zoneIds: input.zoneIds,
      barangays: input.barangays,
      startsAt: input.startsAt === undefined ? undefined : new Date(input.startsAt),
      endsAt: input.endsAt === undefined ? undefined : new Date(input.endsAt),
    },
  });
  await writeAudit(tx, req, {
    action: 'ad.update',
    targetType: 'ad_campaign',
    targetId: id,
    merchantId,
    metadata: { changed: Object.keys(input), ...auditOf(updated) },
  });
}

/** Launches a draft or resumes a paused ad, if it can pay for a tap now. */
export async function activateAd(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; id: string },
): Promise<void> {
  const now = new Date();
  await lockAd(tx, a.id);
  const ad = await loadAd(tx, a.merchantId, a.id);
  const status = adStatus(ad, now);
  if (status !== 'draft' && status !== 'paused') {
    throw new AppError('CONFLICT', status === 'active' ? 'This ad is running' : 'This ad is over');
  }
  const store = await tx.merchant.findUniqueOrThrow({
    where: { id: a.merchantId },
    select: { status: true, zoneId: true },
  });
  if (store.status !== 'active') throw new AppError('CONFLICT', 'Your store must be active');
  if (!ad.zoneIds.length && !store.zoneId) {
    throw new AppError('CONFLICT', 'Pick the areas for this ad', { field: 'zoneIds' });
  }
  if (ad.endsAt <= now) fail('endsAt', 'The ad would already be over');
  if (ad.spentCentavos + ad.bidCentavos > ad.budgetCentavos) {
    throw new AppError('CONFLICT', 'The budget is used up: raise it first', {
      field: 'budgetCentavos',
    });
  }
  if ((await availableBalance(tx, a.merchantId)) < Number(ad.bidCentavos)) {
    throw new AppError('INSUFFICIENT_BALANCE', 'Your store balance is too low to pay for taps');
  }
  await tx.adCampaign.update({
    where: { id: a.id },
    data: { status: 'active', pausedReason: null },
  });
  await writeAudit(tx, req, {
    action: status === 'draft' ? 'ad.launch' : 'ad.resume',
    targetType: 'ad_campaign',
    targetId: a.id,
    merchantId: a.merchantId,
  });
}

export async function pauseAd(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; id: string },
): Promise<void> {
  await lockAd(tx, a.id);
  const ad = await loadAd(tx, a.merchantId, a.id);
  if (adStatus(ad) !== 'active') throw new AppError('CONFLICT', 'This ad is not running');
  await tx.adCampaign.update({
    where: { id: a.id },
    data: { status: 'paused', pausedReason: 'store' },
  });
  await writeAudit(tx, req, {
    action: 'ad.pause',
    targetType: 'ad_campaign',
    targetId: a.id,
    merchantId: a.merchantId,
  });
}

/** Ends a draft, running or paused ad for good. */
export async function endAd(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; id: string },
): Promise<void> {
  const now = new Date();
  await lockAd(tx, a.id);
  const ad = await loadAd(tx, a.merchantId, a.id);
  const status = adStatus(ad, now);
  if (status === 'ended' || status === 'stopped') throw new AppError('CONFLICT', 'This ad is over');
  await tx.adCampaign.update({
    where: { id: a.id },
    data: {
      status: 'ended',
      pausedReason: null,
      endsAt: new Date(
        Math.min(ad.endsAt.getTime(), Math.max(now.getTime(), ad.startsAt.getTime() + 1)),
      ),
    },
  });
  await writeAudit(tx, req, {
    action: 'ad.end',
    targetType: 'ad_campaign',
    targetId: a.id,
    merchantId: a.merchantId,
    metadata: { was: status },
  });
}

/** Admin takedown; the note is shown to the store. */
export async function stopAdByAdmin(
  tx: Tx,
  req: FastifyRequest,
  a: { id: string; note: string },
): Promise<AdRow> {
  await lockAd(tx, a.id);
  const ad = await tx.adCampaign.findUnique({ where: { id: a.id } });
  if (!ad) throw new AppError('NOT_FOUND', 'Ad not found');
  const status = adStatus(ad);
  if (status === 'ended' || status === 'stopped') throw new AppError('CONFLICT', 'This ad is over');
  const stopped = await tx.adCampaign.update({
    where: { id: a.id },
    data: { status: 'stopped', pausedReason: null, adminNote: a.note },
  });
  await writeAudit(tx, req, {
    action: 'ad.stop',
    targetType: 'ad_campaign',
    targetId: a.id,
    merchantId: ad.merchantId,
    metadata: { was: status, note: a.note },
  });
  return stopped;
}

// ------------------------------------------------------------------ performance

export async function adPerformance(tx: Tx, ad: AdRow, now = new Date()): Promise<AdPerformance> {
  const [totals] = await presentAds(tx, [ad]);
  const last = ad.endsAt < now ? ad.endsAt : now;
  if (ad.startsAt > last || ad.status === 'draft') {
    return { days: [], totals: totals?.stats ?? NO_AD_STATS };
  }
  const firstDay = startOfManilaDay(ad.startsAt);
  const earliest = addManilaDays(startOfManilaDay(last), -(MAX_AD_DAYS - 1));
  const from = firstDay > earliest ? firstDay : earliest;
  const rows = await tx.$queryRaw<(CountRow & { day: string })[]>`
    SELECT to_char(i.occurred_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') AS day, ${COUNTS}
    FROM ad_impressions i
    LEFT JOIN orders o ON o.id = i.order_id
    WHERE i.campaign_id = ${ad.id}::uuid AND i.occurred_at >= ${from.toISOString()}::timestamptz
    GROUP BY 1`;
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const days: AdDay[] = [];
  const lastKey = manilaDateKey(last);
  for (let d = from; ; d = addManilaDays(d, 1)) {
    const key = manilaDateKey(d);
    const r = byDay.get(key);
    days.push({
      date: key,
      impressions: Number(r?.impressions ?? 0),
      taps: Number(r?.taps ?? 0),
      orders: Number(r?.orders ?? 0),
      spentCentavos: Number(r?.spent ?? 0),
    });
    if (key >= lastKey) break;
  }
  return { days, totals: totals?.stats ?? NO_AD_STATS };
}

// ------------------------------------------------------------------ worker + orders

/**
 * Every minute: running and paused ads past their end are ended; ads paused because the store
 * balance ran out start again once it covers a tap.
 */
export async function adTick(
  db: Db,
  now = new Date(),
): Promise<{ ended: number; resumed: number }> {
  const ended = await db.adCampaign.updateMany({
    where: { status: { in: ['active', 'paused'] }, endsAt: { lte: now } },
    data: { status: 'ended', pausedReason: null },
  });
  const resumed = await db.$executeRaw`
    UPDATE ad_campaigns a SET status = 'active', paused_reason = NULL, updated_at = now()
    FROM wallets w
    WHERE a.status = 'paused' AND a.paused_reason = 'balance' AND a.ends_at > ${now.toISOString()}::timestamptz
      AND a.spent_centavos + a.bid_centavos <= a.budget_centavos
      AND w.owner_type = 'merchant' AND w.owner_id = a.merchant_id AND w.purpose = 'main'
      AND w.balance_centavos - w.held_centavos >= a.bid_centavos`;
  return { ended: ended.count, resumed };
}

/** Credits the store's latest ad the customer tapped in the last 24 h with this order. */
export async function recordAdConversion(
  tx: Tx,
  a: { userId: string; merchantId: string; orderId: string; now?: Date },
): Promise<boolean> {
  const now = a.now ?? new Date();
  const since = new Date(now.getTime() - AD_CONVERSION_HOURS * 3600_000);
  const [tap] = await tx.$queryRaw<
    { campaign_id: string; zone_id: string | null; barangay: string | null }[]
  >`
    SELECT i.campaign_id, i.zone_id, i.barangay
    FROM ad_impressions i JOIN ad_campaigns c ON c.id = i.campaign_id
    WHERE i.user_id = ${a.userId}::uuid AND i.kind = 'click' AND i.occurred_at >= ${since.toISOString()}::timestamptz
      AND c.merchant_id = ${a.merchantId}::uuid
    ORDER BY i.occurred_at DESC LIMIT 1`;
  if (!tap) return false;
  const { count } = await tx.adImpression.createMany({
    data: {
      campaignId: tap.campaign_id,
      userId: a.userId,
      kind: 'conversion',
      zoneId: tap.zone_id,
      barangay: tap.barangay,
      orderId: a.orderId,
      dedupeKey: `conv:${a.orderId}`,
    },
    skipDuplicates: true,
  });
  return count > 0;
}
