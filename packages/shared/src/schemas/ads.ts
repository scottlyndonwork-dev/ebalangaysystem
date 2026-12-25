import { z } from 'zod';
import { nearSchema } from './browse.js';
import {
  cursorPageQuerySchema,
  dateKeySchema,
  idSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
} from './common.js';
import { merchantSummarySchema } from './merchant.js';

// Hyperlocal ads: a store pays per valid tap from its balance; views are free.

export const adPlacementSchema = z.enum([
  'home_banner',
  'search_top',
  'category_top',
  'store_list',
]);
export type AdPlacement = z.infer<typeof adPlacementSchema>;

/** draft → active ⇄ paused → ended; `stopped` = an admin took it down. */
export const adCampaignStatusSchema = z.enum(['draft', 'active', 'paused', 'ended', 'stopped']);
export type AdCampaignStatus = z.infer<typeof adCampaignStatusSchema>;

/** Why an ad is paused: the store paused it, the budget ran out, or the store balance did. */
export const adPausedReasonSchema = z.enum(['store', 'budget', 'balance']);
export type AdPausedReason = z.infer<typeof adPausedReasonSchema>;

/** Longest an ad may run. */
export const MAX_AD_DAYS = 92;
export const MAX_AD_ZONES = 20;
export const MAX_AD_BARANGAYS = 100;
/** An order within this long of a tap counts for the ad. */
export const AD_CONVERSION_HOURS = 24;

export const adStatsSchema = z.object({
  impressions: z.number().int(),
  taps: z.number().int(),
  /** Taps the store paid for (one per customer per day; staff and repeat taps are free). */
  paidTaps: z.number().int(),
  /** Orders within 24 h of a tap, leaving out cancelled ones. */
  orders: z.number().int(),
  spentCentavos: nonNegativeCentavosSchema,
  /** Null until the ad brings an order. */
  costPerOrderCentavos: nonNegativeCentavosSchema.nullable(),
});
export type AdStats = z.infer<typeof adStatsSchema>;

export const adCampaignSchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  name: z.string(),
  headline: z.string().nullable(),
  /** Null = the store's cover photo. */
  creativeUrl: z.string().nullable(),
  placement: adPlacementSchema,
  budgetCentavos: nonNegativeCentavosSchema,
  bidCentavos: nonNegativeCentavosSchema,
  /** Empty = the store's own zone. */
  zoneIds: z.array(idSchema),
  /** Empty = every barangay in those zones. */
  barangays: z.array(z.string()),
  status: adCampaignStatusSchema,
  pausedReason: adPausedReasonSchema.nullable(),
  /** Why an admin stopped it. */
  adminNote: z.string().nullable(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  createdAt: timestampSchema,
  stats: adStatsSchema,
});
export type AdCampaign = z.infer<typeof adCampaignSchema>;

const positiveCentavos = nonNegativeCentavosSchema.refine((v) => v > 0, 'Must be more than zero');
const unique = <T>(xs: T[]) => new Set(xs).size === xs.length;

const adCampaignFields = z.object({
  name: z.string().trim().min(3).max(80),
  headline: z.string().trim().min(1).max(90).nullable(),
  /** From POST …/ad-campaigns/creative; null = the store's cover photo. */
  creativeFileKey: z.string().min(1).max(300).nullable(),
  placement: adPlacementSchema,
  budgetCentavos: positiveCentavos,
  bidCentavos: positiveCentavos,
  zoneIds: z.array(idSchema).max(MAX_AD_ZONES).refine(unique, 'Duplicate zone'),
  barangays: z
    .array(z.string().trim().min(1).max(80))
    .max(MAX_AD_BARANGAYS)
    .refine((b) => unique(b.map((x) => x.toLowerCase())), 'Duplicate barangay'),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
});
export type AdCampaignFields = z.infer<typeof adCampaignFields>;

/** Rules on a whole ad; the API runs them again on an edit merged with what is stored. */
export function adCampaignIssues(v: AdCampaignFields): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  const ms = Date.parse(v.endsAt) - Date.parse(v.startsAt);
  if (!(ms > 0 && ms <= MAX_AD_DAYS * 86_400_000)) {
    out.push({ path: 'endsAt', message: `Must end after it starts, within ${MAX_AD_DAYS} days` });
  }
  if (v.budgetCentavos < v.bidCentavos) {
    out.push({ path: 'budgetCentavos', message: 'The budget must cover at least one tap' });
  }
  return out;
}

export const createAdCampaignInputSchema = adCampaignFields
  .extend({
    headline: adCampaignFields.shape.headline.default(null),
    creativeFileKey: adCampaignFields.shape.creativeFileKey.default(null),
    zoneIds: adCampaignFields.shape.zoneIds.default([]),
    barangays: adCampaignFields.shape.barangays.default([]),
  })
  .superRefine((v, ctx) => {
    for (const i of adCampaignIssues(v)) ctx.addIssue({ code: 'custom', ...i, path: [i.path] });
  });
export type CreateAdCampaignInput = z.input<typeof createAdCampaignInputSchema>;

/** A draft can change anything; once launched, not the placement, nor a start that has passed. */
export const updateAdCampaignInputSchema = adCampaignFields
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateAdCampaignInput = z.infer<typeof updateAdCampaignInputSchema>;

export const merchantAdCampaignsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: adCampaignStatusSchema.optional(),
});
export type MerchantAdCampaignsQuery = z.input<typeof merchantAdCampaignsQuerySchema>;

export const adDaySchema = z.object({
  /** Manila date. */
  date: dateKeySchema,
  impressions: z.number().int(),
  taps: z.number().int(),
  orders: z.number().int(),
  spentCentavos: nonNegativeCentavosSchema,
});
export type AdDay = z.infer<typeof adDaySchema>;

/** Day by day from the start (at most MAX_AD_DAYS), days without activity included. */
export const adPerformanceSchema = z.object({
  days: z.array(adDaySchema),
  totals: adStatsSchema,
});
export type AdPerformance = z.infer<typeof adPerformanceSchema>;

export const adZoneSchema = z.object({
  id: idSchema,
  name: z.string(),
  city: z.string(),
  /** GeoJSON Polygon. */
  boundary: z.unknown(),
  /** Barangay names known in this zone (stores and delivery addresses), A–Z. */
  barangays: z.array(z.string()),
});
export type AdZone = z.infer<typeof adZoneSchema>;

/** What the ad editor needs: limits, where ads can run, and (with finance.view) the balance. */
export const adOptionsSchema = z.object({
  minBidCentavos: nonNegativeCentavosSchema,
  minBudgetCentavos: nonNegativeCentavosSchema,
  /** Store balance available for taps; null without finance.view. */
  balanceCentavos: z.number().int().nullable(),
  ownZoneId: idSchema.nullable(),
  zones: z.array(adZoneSchema),
});
export type AdOptions = z.infer<typeof adOptionsSchema>;

export const adminStopAdInputSchema = z.object({ note: z.string().trim().min(3).max(300) });
export type AdminStopAdInput = z.infer<typeof adminStopAdInputSchema>;

export const adminAdCampaignsQuerySchema = merchantAdCampaignsQuerySchema.extend({
  merchantId: idSchema.optional(),
});
export type AdminAdCampaignsQuery = z.input<typeof adminAdCampaignsQuerySchema>;

// ------------------------------------------------------------------ customer side

export const publicAdsQuerySchema = nearSchema.extend({
  placement: adPlacementSchema,
  /** The delivery address's barangay; ads aimed at barangays need it. */
  barangay: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(10).default(3),
});
export type PublicAdsQuery = z.input<typeof publicAdsQuerySchema>;

export const publicAdSchema = z.object({
  /** Signed; send it back with views and taps. Valid for a few hours. */
  token: z.string(),
  campaignId: idSchema,
  placement: adPlacementSchema,
  headline: z.string().nullable(),
  /** The ad picture, else the store's cover photo. */
  imageUrl: z.string().nullable(),
  store: merchantSummarySchema,
});
export type PublicAd = z.infer<typeof publicAdSchema>;

export const publicAdListSchema = z.object({ items: z.array(publicAdSchema) });
export type PublicAdList = z.infer<typeof publicAdListSchema>;

const adTokenSchema = z.string().min(20).max(400);
export const adImpressionsInputSchema = z.object({
  tokens: z.array(adTokenSchema).min(1).max(20),
});
export type AdImpressionsInput = z.infer<typeof adImpressionsInputSchema>;

export const adTapInputSchema = z.object({ token: adTokenSchema });
export type AdTapInput = z.infer<typeof adTapInputSchema>;

/** Where to take the customer after a tap. */
export const adTapResultSchema = z.object({ merchantId: idSchema, slug: z.string() });
export type AdTapResult = z.infer<typeof adTapResultSchema>;
