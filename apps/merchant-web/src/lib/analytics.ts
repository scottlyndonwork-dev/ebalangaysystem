import type { AnalyticsSeriesPoint, MerchantAnalytics } from '@ebalangay/shared';

export interface DayRange {
  /** Manila calendar days, "YYYY-MM-DD", both included. */
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar day a picker Date stands for (the picker works in the browser's own time zone). */
export const dateKeyOf = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A "YYYY-MM-DD" day as a picker Date (local midnight). */
export function dateOfKey(key: string): Date {
  const [y = 0, m = 1, d = 1] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Day arithmetic on keys, free of time zones. */
export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const ANALYTICS_PRESETS = ['last7', 'last30', 'last90', 'thisMonth', 'lastMonth'] as const;
export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];

/** Preset ranges ending today (Manila day `today`). */
export function presetRange(preset: AnalyticsPreset, today: string): DayRange {
  const monthStart = `${today.slice(0, 8)}01`;
  switch (preset) {
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'last90':
      return { from: addDays(today, -89), to: today };
    case 'thisMonth':
      return { from: monthStart, to: today };
    case 'lastMonth': {
      const to = addDays(monthStart, -1);
      return { from: `${to.slice(0, 8)}01`, to };
    }
  }
}

/** Percent change; null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

/** Basis points as a percent string, e.g. 1250 -> "12.5%". */
export const formatBps = (bps: number): string => `${(bps / 100).toFixed(1)}%`;

/** Orders per weekday (rows, 0 = Sunday) and hour (columns); missing cells are 0. */
export function peakGrid(peakHours: MerchantAnalytics['peakHours']): number[][] {
  const orders = new Map(peakHours.map((c) => [c.weekday * 24 + c.hour, c.orders]));
  return Array.from({ length: 7 }, (_, d) =>
    Array.from({ length: 24 }, (_, h) => orders.get(d * 24 + h) ?? 0),
  );
}

export interface ComparedPoint {
  bucket: string;
  revenue: number;
  orders: number;
  prep: number | null;
  /** The bucket in the same place of the previous period. */
  previousRevenue: number | null;
  previousOrders: number | null;
}

/** Lines the previous period up with this one, bucket by bucket. */
export function compareSeries(
  series: readonly AnalyticsSeriesPoint[],
  previous: readonly AnalyticsSeriesPoint[],
): ComparedPoint[] {
  return series.map((p, i) => ({
    bucket: p.bucket,
    revenue: p.revenueCentavos,
    orders: p.orders,
    prep: p.averagePrepMinutes,
    previousRevenue: previous[i]?.revenueCentavos ?? null,
    previousOrders: previous[i]?.orders ?? null,
  }));
}

/** Product ids worth a price check: the best sellers that still exist. */
export function comparableProductIds(
  analytics: Pick<MerchantAnalytics, 'topProducts'>,
  max: number,
): string[] {
  const ids = [...analytics.topProducts.byRevenue, ...analytics.topProducts.byQuantity]
    .map((p) => p.productId)
    .filter((id): id is string => id !== null);
  return [...new Set(ids)].slice(0, max);
}

export const exportFileName = (range: DayRange, format: 'csv' | 'pdf'): string =>
  `ebalangay-analytics-${range.from}-to-${range.to}.${format}`;
