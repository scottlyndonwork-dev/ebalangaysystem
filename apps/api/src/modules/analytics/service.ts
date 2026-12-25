import {
  addManilaDays,
  type AnalyticsGranularity,
  type AnalyticsKpi,
  type AnalyticsPromo,
  type AnalyticsSeriesPoint,
  type AnalyticsTopProduct,
  DEFAULT_ANALYTICS_DAYS,
  type MerchantAnalytics,
  manilaDateKey,
  manilaWallTimeToUtc,
} from '@ebalangay/shared';
import { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';

const TOP_PRODUCTS = 10;
const TOP_PROMOS = 20;

/** Manila days [from, to] as UTC instants [start, end). */
export interface Span {
  from: string;
  to: string;
  start: Date;
  end: Date;
}

const spanOf = (from: string, to: string): Span => ({
  from,
  to,
  start: manilaWallTimeToUtc(from),
  end: addManilaDays(manilaWallTimeToUtc(to), 1),
});

/** Defaults to the last DEFAULT_ANALYTICS_DAYS days; rejects impossible or future days. */
export function resolveRange(q: { from?: string; to?: string }, now = new Date()) {
  const today = manilaDateKey(now);
  const to = q.to ?? (q.from && q.from > today ? q.from : today);
  const from =
    q.from ?? manilaDateKey(addManilaDays(manilaWallTimeToUtc(to), 1 - DEFAULT_ANALYTICS_DAYS));
  for (const [field, key] of [
    ['from', from],
    ['to', to],
  ] as const) {
    // "2026-02-31" has the right shape but is no day.
    if (manilaDateKey(manilaWallTimeToUtc(key)) !== key) {
      throw new AppError('VALIDATION_FAILED', 'Not a calendar day', { field });
    }
  }
  if (from > to)
    throw new AppError('VALIDATION_FAILED', 'Must be on or after the start', { field: 'to' });
  if (from > today)
    throw new AppError('VALIDATION_FAILED', 'Choose today or an earlier day', { field: 'from' });
  const current = spanOf(from, to);
  const days = Math.round((current.end.getTime() - current.start.getTime()) / 86_400_000);
  const previous = spanOf(
    manilaDateKey(addManilaDays(current.start, -days)),
    manilaDateKey(addManilaDays(current.start, -1)),
  );
  return { today, current, previous };
}

interface KpiRow {
  k: string;
  orders: number;
  delivered: number;
  cancelled: number;
  revenue: bigint;
}

const kpiOf = (r: KpiRow | undefined): AnalyticsKpi => {
  const revenue = Number(r?.revenue ?? 0n);
  const orders = r?.orders ?? 0;
  const delivered = r?.delivered ?? 0;
  const cancelled = r?.cancelled ?? 0;
  return {
    revenueCentavos: revenue,
    orders,
    deliveredOrders: delivered,
    cancelledOrders: cancelled,
    averageOrderCentavos: delivered ? Math.round(revenue / delivered) : 0,
    cancellationRateBps: orders ? Math.round((cancelled * 10_000) / orders) : 0,
  };
};

/** One round trip for several named spans. */
export async function kpis<K extends string>(
  tx: Tx,
  merchantId: string,
  spans: Record<K, Span>,
): Promise<Record<K, AnalyticsKpi>> {
  const entries = Object.entries(spans) as [K, Span][];
  const values = Prisma.join(
    entries.map(([k, s]) => Prisma.sql`(${k}, ${s.start}::timestamptz, ${s.end}::timestamptz)`),
  );
  const rows = await tx.$queryRaw<KpiRow[]>`
    SELECT r.k,
      count(o.id)::int AS orders,
      count(o.id) FILTER (WHERE o.status = 'delivered')::int AS delivered,
      count(o.id) FILTER (WHERE o.status IN ('cancelled', 'failed'))::int AS cancelled,
      coalesce(sum(o.subtotal_centavos) FILTER (WHERE o.status = 'delivered'), 0)::bigint AS revenue
    FROM (VALUES ${values}) AS r(k, s, e)
    LEFT JOIN orders o
      ON o.merchant_id = ${merchantId}::uuid AND o.placed_at >= r.s AND o.placed_at < r.e
    GROUP BY r.k`;
  return Object.fromEntries(
    entries.map(([k]) => [k, kpiOf(rows.find((r) => r.k === k))]),
  ) as Record<K, AnalyticsKpi>;
}

interface SeriesRow {
  bucket: string;
  orders: number;
  delivered: number;
  revenue: bigint;
  prep: number | null;
  prep_orders: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Every bucket in the span, empty ones included, plus the span's prep average. */
export async function series(tx: Tx, merchantId: string, span: Span, unit: AnalyticsGranularity) {
  const rows = await tx.$queryRaw<SeriesRow[]>`
    WITH buckets AS (
      SELECT DISTINCT date_trunc(${unit}, d)::date AS bucket
      FROM generate_series(${span.from}::date::timestamp, ${span.to}::date::timestamp, interval '1 day') AS d
    ), o AS (
      SELECT date_trunc(${unit}, placed_at AT TIME ZONE 'Asia/Manila')::date AS bucket,
        status, subtotal_centavos,
        CASE WHEN ready_at >= confirmed_at
          THEN extract(epoch FROM ready_at - confirmed_at) / 60 END AS prep
      FROM orders
      WHERE merchant_id = ${merchantId}::uuid AND placed_at >= ${span.start} AND placed_at < ${span.end}
    )
    SELECT to_char(b.bucket, 'YYYY-MM-DD') AS bucket,
      count(o.bucket)::int AS orders,
      count(o.bucket) FILTER (WHERE o.status = 'delivered')::int AS delivered,
      coalesce(sum(o.subtotal_centavos) FILTER (WHERE o.status = 'delivered'), 0)::bigint AS revenue,
      avg(o.prep)::float8 AS prep,
      count(o.prep)::int AS prep_orders
    FROM buckets b LEFT JOIN o ON o.bucket = b.bucket
    GROUP BY b.bucket
    ORDER BY b.bucket`;
  const points: AnalyticsSeriesPoint[] = rows.map((r) => ({
    bucket: r.bucket,
    revenueCentavos: Number(r.revenue),
    orders: r.orders,
    deliveredOrders: r.delivered,
    averagePrepMinutes: r.prep === null ? null : round1(r.prep),
  }));
  const prepOrders = rows.reduce((n, r) => n + r.prep_orders, 0);
  const prepTotal = rows.reduce((n, r) => n + (r.prep ?? 0) * r.prep_orders, 0);
  return { points, averagePrepMinutes: prepOrders ? round1(prepTotal / prepOrders) : null };
}

export async function peakHours(tx: Tx, merchantId: string, span: Span) {
  return tx.$queryRaw<{ weekday: number; hour: number; orders: number }[]>`
    SELECT extract(dow FROM placed_at AT TIME ZONE 'Asia/Manila')::int AS weekday,
      extract(hour FROM placed_at AT TIME ZONE 'Asia/Manila')::int AS hour,
      count(*)::int AS orders
    FROM orders
    WHERE merchant_id = ${merchantId}::uuid AND placed_at >= ${span.start} AND placed_at < ${span.end}
    GROUP BY 1, 2
    ORDER BY 1, 2`;
}

interface TopRow {
  product_id: string | null;
  name: string;
  quantity: number;
  revenue: bigint;
}

/** Delivered lines that were not removed; deleted products group by the name they sold under. */
export async function topProducts(tx: Tx, merchantId: string, span: Span) {
  const top = async (order: Prisma.Sql) => {
    const rows = await tx.$queryRaw<TopRow[]>`
      SELECT oi.product_id, coalesce(max(p.name), max(oi.name)) AS name,
        sum(oi.quantity)::int AS quantity, sum(oi.line_total_centavos)::bigint AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.merchant_id = ${merchantId}::uuid AND o.status = 'delivered'
        AND o.placed_at >= ${span.start} AND o.placed_at < ${span.end} AND oi.removed_at IS NULL
      GROUP BY oi.product_id, CASE WHEN oi.product_id IS NULL THEN oi.name END
      ORDER BY ${order}, name
      LIMIT ${TOP_PRODUCTS}`;
    return rows.map((r): AnalyticsTopProduct => ({
      productId: r.product_id,
      name: r.name,
      quantity: r.quantity,
      revenueCentavos: Number(r.revenue),
    }));
  };
  return {
    byQuantity: await top(Prisma.sql`quantity DESC, revenue DESC`),
    byRevenue: await top(Prisma.sql`revenue DESC, quantity DESC`),
  };
}

/** Customers with a delivered order in the span; new when it holds their first one here. */
export async function customerSplit(tx: Tx, merchantId: string, span: Span) {
  const [row] = await tx.$queryRaw<{ new: number; returning: number }[]>`
    WITH firsts AS (
      SELECT customer_id, min(placed_at) AS first_at
      FROM orders
      WHERE merchant_id = ${merchantId}::uuid AND status = 'delivered'
        AND customer_id IS NOT NULL AND placed_at < ${span.end}
      GROUP BY customer_id
      HAVING max(placed_at) >= ${span.start}
    )
    SELECT count(*) FILTER (WHERE first_at >= ${span.start})::int AS new,
      count(*) FILTER (WHERE first_at < ${span.start})::int AS returning
    FROM firsts`;
  return { new: row?.new ?? 0, returning: row?.returning ?? 0 };
}

interface PromoRow {
  kind: AnalyticsPromo['kind'];
  id: string;
  name: string;
  orders: number;
  discount: bigint;
  revenue: bigint;
}

/** The store's own discounts and vouchers, and flash sales it sold in, on delivered orders. */
export async function promos(tx: Tx, merchantId: string, span: Span): Promise<AnalyticsPromo[]> {
  const rows = await tx.$queryRaw<PromoRow[]>`
    WITH o AS (
      SELECT id, voucher_id, subtotal_centavos FROM orders
      WHERE merchant_id = ${merchantId}::uuid AND status = 'delivered'
        AND placed_at >= ${span.start} AND placed_at < ${span.end}
    ), lines AS (
      SELECT oi.order_id, oi.discount_id, oi.flash_sale_event_id, oi.line_total_centavos,
        coalesce((oi.original_unit_price_centavos - oi.unit_price_centavos) * oi.quantity, 0) AS saved
      FROM order_items oi JOIN o ON o.id = oi.order_id
      WHERE oi.removed_at IS NULL AND (oi.discount_id IS NOT NULL OR oi.flash_sale_event_id IS NOT NULL)
    )
    SELECT 'discount' AS kind, d.id, d.name, count(DISTINCT l.order_id)::int AS orders,
      sum(l.saved)::bigint AS discount, sum(l.line_total_centavos)::bigint AS revenue
    FROM lines l JOIN discounts d ON d.id = l.discount_id
    WHERE l.flash_sale_event_id IS NULL AND d.merchant_id = ${merchantId}::uuid
    GROUP BY d.id, d.name
    UNION ALL
    SELECT 'flash_sale', f.id, f.name, count(DISTINCT l.order_id)::int,
      sum(l.saved)::bigint, sum(l.line_total_centavos)::bigint
    FROM lines l JOIN flash_sale_events f ON f.id = l.flash_sale_event_id
    GROUP BY f.id, f.name
    UNION ALL
    SELECT 'voucher', v.id, v.code, count(*)::int,
      coalesce(sum(r.discount_centavos), 0)::bigint, sum(o.subtotal_centavos)::bigint
    FROM o JOIN vouchers v ON v.id = o.voucher_id
    LEFT JOIN voucher_redemptions r ON r.order_id = o.id
    WHERE v.merchant_id = ${merchantId}::uuid
    GROUP BY v.id, v.code
    ORDER BY revenue DESC, id
    LIMIT ${TOP_PROMOS}`;
  return rows.map((r) => ({
    kind: r.kind,
    id: r.id,
    name: r.name,
    orders: r.orders,
    discountCentavos: Number(r.discount),
    revenueCentavos: Number(r.revenue),
  }));
}

export async function wholesale(tx: Tx, merchantId: string, current: Span, previous: Span) {
  const [row] = await tx.$queryRaw<{ revenue: bigint; delivered: number; previous: bigint }[]>`
    SELECT
      coalesce(sum(subtotal_centavos) FILTER (WHERE placed_at >= ${current.start}), 0)::bigint AS revenue,
      count(*) FILTER (WHERE placed_at >= ${current.start})::int AS delivered,
      coalesce(sum(subtotal_centavos) FILTER (WHERE placed_at < ${current.start}), 0)::bigint AS previous
    FROM orders
    WHERE merchant_id = ${merchantId}::uuid AND type = 'wholesale' AND status = 'delivered'
      AND placed_at >= ${previous.start} AND placed_at < ${current.end}`;
  return {
    revenueCentavos: Number(row?.revenue ?? 0n),
    deliveredOrders: row?.delivered ?? 0,
    previousRevenueCentavos: Number(row?.previous ?? 0n),
  };
}

/** Live order data; run inside the store's merchant context. */
export async function merchantAnalytics(
  tx: Tx,
  merchantId: string,
  q: { from?: string; to?: string; granularity: AnalyticsGranularity },
  now = new Date(),
): Promise<MerchantAnalytics> {
  const { today, current, previous } = resolveRange(q, now);
  const day = (offset: number) => {
    const key = manilaDateKey(addManilaDays(manilaWallTimeToUtc(today), offset));
    return spanOf(key, key);
  };
  const k = await kpis(tx, merchantId, {
    today: day(0),
    yesterday: day(-1),
    lastWeek: day(-7),
    current,
    previous,
  });
  const s = await series(tx, merchantId, current, q.granularity);
  const ps = await series(tx, merchantId, previous, q.granularity);
  return {
    range: {
      from: current.from,
      to: current.to,
      granularity: q.granularity,
      previousFrom: previous.from,
      previousTo: previous.to,
    },
    today: { date: today, today: k.today, yesterday: k.yesterday, sameDayLastWeek: k.lastWeek },
    totals: k.current,
    previousTotals: k.previous,
    series: s.points,
    previousSeries: ps.points,
    peakHours: await peakHours(tx, merchantId, current),
    topProducts: await topProducts(tx, merchantId, current),
    customers: await customerSplit(tx, merchantId, current),
    previousCustomers: await customerSplit(tx, merchantId, previous),
    prepTime: {
      averageMinutes: s.averagePrepMinutes,
      previousAverageMinutes: ps.averagePrepMinutes,
    },
    promos: await promos(tx, merchantId, current),
    wholesale: await wholesale(tx, merchantId, current, previous),
  };
}
