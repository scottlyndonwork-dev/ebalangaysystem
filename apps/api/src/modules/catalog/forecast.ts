import {
  addManilaDays,
  type InventoryItem,
  manilaDateKey,
  startOfManilaDay,
  toManilaParts,
} from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';

export const FORECAST_WEEKS = 4;

/**
 * Average units sold per product and weekday over the last 4 full weeks (nightly). Counts app
 * orders on the day they are for, plus walk-in sales. A new store or product is averaged over the
 * weeks it has been selling, not over 4.
 */
export async function rebuildForecasts(db: Db, now = new Date()): Promise<{ rows: number }> {
  const to = startOfManilaDay(now);
  const from = addManilaDays(to, -7 * FORECAST_WEEKS);
  const firstDay = manilaDateKey(from);
  const lastDay = manilaDateKey(addManilaDays(to, -1));
  return db.$transaction(
    async (tx) => {
      const rows = await tx.$executeRaw`
        WITH sales AS (
          SELECT o.merchant_id, i.product_id, i.quantity AS units,
            (coalesce(o.scheduled_for, o.placed_at) AT TIME ZONE 'Asia/Manila')::date AS day
          FROM order_items i
          JOIN orders o ON o.id = i.order_id
          WHERE i.product_id IS NOT NULL AND i.removed_at IS NULL
            AND o.status NOT IN ('pending_payment', 'cancelled')
            AND coalesce(o.scheduled_for, o.placed_at) >= ${from}
            AND coalesce(o.scheduled_for, o.placed_at) < ${to}
          UNION ALL
          SELECT merchant_id, product_id, -delta,
            (created_at AT TIME ZONE 'Asia/Manila')::date
          FROM inventory_movements
          WHERE reason = 'walk_in' AND created_at >= ${from} AND created_at < ${to}
        ),
        opened AS (SELECT merchant_id, min(day) AS day FROM sales GROUP BY merchant_id),
        days AS (
          SELECT d::date AS day, extract(dow FROM d)::int AS weekday
          FROM generate_series(${firstDay}::timestamp, ${lastDay}::timestamp, interval '1 day') d
        ),
        sold AS (
          SELECT product_id, extract(dow FROM day)::int AS weekday, sum(units) AS units
          FROM sales GROUP BY 1, 2
        ),
        averaged AS (
          SELECT p.id, s.weekday, p.merchant_id, s.units, greatest(1, (
            SELECT count(*)::int FROM days d
            WHERE d.weekday = s.weekday
              AND d.day >= greatest(o.day, (p.created_at AT TIME ZONE 'Asia/Manila')::date)
          )) AS weeks
          FROM sold s
          JOIN products p ON p.id = s.product_id AND p.deleted_at IS NULL AND p.archived_at IS NULL
          JOIN opened o ON o.merchant_id = p.merchant_id
          WHERE s.units > 0
        )
        INSERT INTO inventory_forecasts
          (product_id, weekday, merchant_id, avg_quantity, weeks, computed_at)
        SELECT id, weekday, merchant_id, round(units::numeric / weeks, 2), weeks, ${now}
        FROM averaged
        ON CONFLICT (product_id, weekday) DO UPDATE SET
          avg_quantity = EXCLUDED.avg_quantity, weeks = EXCLUDED.weeks,
          merchant_id = EXCLUDED.merchant_id, computed_at = EXCLUDED.computed_at`;
      // Whatever this run did not write has no sales left in the window.
      await tx.inventoryForecast.deleteMany({ where: { computedAt: { not: now } } });
      return { rows };
    },
    { timeout: 120_000 },
  );
}

/** "Likely need 40 tomorrow", by product. Products without enough sales are left out. */
export async function forecastTomorrow(
  tx: Tx,
  productIds: readonly string[],
  now = new Date(),
): Promise<Map<string, NonNullable<InventoryItem['forecastTomorrow']>>> {
  const rows = await tx.inventoryForecast.findMany({
    where: {
      productId: { in: [...new Set(productIds)] },
      weekday: toManilaParts(addManilaDays(now, 1)).dayOfWeek,
      avgQuantity: { gt: 0 },
    },
  });
  return new Map(
    rows.map((r) => [r.productId, { quantity: Math.ceil(Number(r.avgQuantity)), weeks: r.weeks }]),
  );
}
