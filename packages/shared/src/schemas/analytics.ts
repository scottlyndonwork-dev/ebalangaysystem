import { z } from 'zod';
import { basisPointsSchema, centavosSchema, dateKeySchema, idSchema } from './common.js';

export const ANALYTICS_GRANULARITIES = ['day', 'week', 'month'] as const;
export const analyticsGranularitySchema = z.enum(ANALYTICS_GRANULARITIES);
export type AnalyticsGranularity = z.infer<typeof analyticsGranularitySchema>;

/** Longest range one dashboard or export covers. */
export const MAX_ANALYTICS_DAYS = 366;
/** Range when none is given: the last 30 Manila days, today included. */
export const DEFAULT_ANALYTICS_DAYS = 30;
/** The price comparison shows a range only when this many other stores sell something similar. */
export const PRICE_COMPARISON_MIN_STORES = 5;
export const MAX_PRICE_COMPARISON_PRODUCTS = 20;

const DAY_MS = 86_400_000;

const rangeFields = {
  /** Manila calendar days, both included. */
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
  granularity: analyticsGranularitySchema.default('day'),
};

const rangeOk = (q: { from?: string | undefined; to?: string | undefined }) =>
  !q.from ||
  !q.to ||
  (q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) < MAX_ANALYTICS_DAYS * DAY_MS);
const rangeMessage = { path: ['to'], message: 'Must be on or after the start, within a year' };

export const analyticsQuerySchema = z.object(rangeFields).refine(rangeOk, rangeMessage);
export type AnalyticsQuery = z.input<typeof analyticsQuerySchema>;

export const ANALYTICS_EXPORT_FORMATS = ['csv', 'pdf'] as const;
export const analyticsExportQuerySchema = z
  .object({ ...rangeFields, format: z.enum(ANALYTICS_EXPORT_FORMATS).default('csv') })
  .refine(rangeOk, rangeMessage);
export type AnalyticsExportQuery = z.input<typeof analyticsExportQuerySchema>;

/**
 * Orders count by placed time (Manila). Revenue is item sales (subtotal) of delivered orders, before
 * order-level vouchers and without delivery fees or tips. Cancelled counts cancelled and failed.
 */
export const analyticsKpiSchema = z.object({
  revenueCentavos: centavosSchema,
  orders: z.number().int().nonnegative(),
  deliveredOrders: z.number().int().nonnegative(),
  cancelledOrders: z.number().int().nonnegative(),
  /** Revenue / delivered orders; 0 when none were delivered. */
  averageOrderCentavos: centavosSchema,
  /** Cancelled / orders. */
  cancellationRateBps: basisPointsSchema,
});
export type AnalyticsKpi = z.infer<typeof analyticsKpiSchema>;

export const analyticsSeriesPointSchema = z.object({
  /** First Manila day of the bucket (a Monday for weeks, the 1st for months). */
  bucket: dateKeySchema,
  revenueCentavos: centavosSchema,
  orders: z.number().int().nonnegative(),
  deliveredOrders: z.number().int().nonnegative(),
  /** From confirmed to ready; null when no order in the bucket has both. */
  averagePrepMinutes: z.number().nonnegative().nullable(),
});
export type AnalyticsSeriesPoint = z.infer<typeof analyticsSeriesPointSchema>;

export const analyticsTopProductSchema = z.object({
  /** Null when the product was deleted since. */
  productId: idSchema.nullable(),
  name: z.string(),
  quantity: z.number().int().nonnegative(),
  revenueCentavos: centavosSchema,
});
export type AnalyticsTopProduct = z.infer<typeof analyticsTopProductSchema>;

export const ANALYTICS_PROMO_KINDS = ['discount', 'voucher', 'flash_sale'] as const;
export const analyticsPromoSchema = z.object({
  kind: z.enum(ANALYTICS_PROMO_KINDS),
  id: idSchema,
  name: z.string(),
  /** Delivered orders that used it. */
  orders: z.number().int().nonnegative(),
  /** What customers saved. */
  discountCentavos: centavosSchema,
  /** Item sales it touched: the discounted lines, or the whole order for vouchers. */
  revenueCentavos: centavosSchema,
});
export type AnalyticsPromo = z.infer<typeof analyticsPromoSchema>;

const customerSplitSchema = z.object({
  /** First delivered order at this store falls in the range. */
  new: z.number().int().nonnegative(),
  returning: z.number().int().nonnegative(),
});

export const merchantAnalyticsSchema = z.object({
  range: z.object({
    from: dateKeySchema,
    to: dateKeySchema,
    granularity: analyticsGranularitySchema,
    /** The same number of days right before. */
    previousFrom: dateKeySchema,
    previousTo: dateKeySchema,
  }),
  today: z.object({
    date: dateKeySchema,
    today: analyticsKpiSchema,
    yesterday: analyticsKpiSchema,
    sameDayLastWeek: analyticsKpiSchema,
  }),
  totals: analyticsKpiSchema,
  previousTotals: analyticsKpiSchema,
  /** Every bucket in the range, empty ones included. */
  series: z.array(analyticsSeriesPointSchema),
  previousSeries: z.array(analyticsSeriesPointSchema),
  /** Orders placed per Manila weekday (0 = Sunday) and hour; cells with none are left out. */
  peakHours: z.array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      hour: z.number().int().min(0).max(23),
      orders: z.number().int().positive(),
    }),
  ),
  topProducts: z.object({
    byQuantity: z.array(analyticsTopProductSchema),
    byRevenue: z.array(analyticsTopProductSchema),
  }),
  customers: customerSplitSchema,
  previousCustomers: customerSplitSchema,
  prepTime: z.object({
    averageMinutes: z.number().nonnegative().nullable(),
    previousAverageMinutes: z.number().nonnegative().nullable(),
  }),
  promos: z.array(analyticsPromoSchema),
  /** Wholesale orders only; they are also part of the totals. */
  wholesale: z.object({
    revenueCentavos: centavosSchema,
    deliveredOrders: z.number().int().nonnegative(),
    previousRevenueCentavos: centavosSchema,
  }),
});
export type MerchantAnalytics = z.infer<typeof merchantAnalyticsSchema>;

/** "id1,id2" or repeated ?productIds= params. */
export const priceComparisonQuerySchema = z.object({
  productIds: z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
    z.array(idSchema).min(1).max(MAX_PRICE_COMPARISON_PRODUCTS),
  ),
});
export type PriceComparisonQuery = z.input<typeof priceComparisonQuerySchema>;

/** Prices of similar items at other active stores in the same city, never naming them. */
export const priceComparisonItemSchema = z.object({
  productId: idSchema,
  name: z.string(),
  yourPriceCentavos: centavosSchema,
  /** Null (and the range too) when fewer than PRICE_COMPARISON_MIN_STORES stores compare. */
  stores: z.number().int().nonnegative().nullable(),
  minCentavos: centavosSchema.nullable(),
  medianCentavos: centavosSchema.nullable(),
  maxCentavos: centavosSchema.nullable(),
});
export type PriceComparisonItem = z.infer<typeof priceComparisonItemSchema>;
export const priceComparisonSchema = z.object({ items: z.array(priceComparisonItemSchema) });
export type PriceComparison = z.infer<typeof priceComparisonSchema>;
