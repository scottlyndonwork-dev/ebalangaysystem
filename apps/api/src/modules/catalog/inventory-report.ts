import {
  addManilaDays,
  type InventoryReport,
  manilaDateKey,
  manilaWallTimeToUtc,
} from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { pageOf } from './service.js';

interface Moved {
  sold: number;
  cancelled: number;
  walk_in: number;
  wasted: number;
  restocked: number;
  returned: number;
  net: number;
}
interface Row extends Moved {
  id: string;
  product_id: string;
  product_name: string;
  variant_id: string | null;
  variant_name: string | null;
  sku: string | null;
  closing: number | null;
}

/** Whatever has no column of its own counts as an adjustment, so a row always adds up. */
const unitsOf = (m: Moved) => ({
  sold: m.sold,
  cancelled: m.cancelled,
  walkIn: m.walk_in,
  wasted: m.wasted,
  restocked: m.restocked,
  returned: m.returned,
  adjusted: m.net + m.sold + m.walk_in + m.wasted - m.cancelled - m.restocked - m.returned,
});

/** What moved on one Manila day. Stock at the day's end is today's stock minus what came after. */
export async function inventoryReport(
  tx: Tx,
  merchantId: string,
  q: { date?: string; cursor?: string; limit: number },
  now = new Date(),
): Promise<InventoryReport> {
  const date = q.date ?? manilaDateKey(now);
  const from = manilaWallTimeToUtc(date);
  // "2026-02-31" has the right shape but is no day.
  if (manilaDateKey(from) !== date || from > now) {
    throw new AppError('VALIDATION_FAILED', 'Choose today or an earlier day', { field: 'date' });
  }
  const to = addManilaDays(from, 1);

  const rows = await tx.$queryRaw<Row[]>`
    WITH moved AS (
      SELECT product_id, variant_id, min(id::text) AS id,
        (-coalesce(sum(delta) FILTER (WHERE reason = 'sale'), 0))::int AS sold,
        coalesce(sum(delta) FILTER (WHERE reason = 'cancel'), 0)::int AS cancelled,
        (-coalesce(sum(delta) FILTER (WHERE reason = 'walk_in'), 0))::int AS walk_in,
        (-coalesce(sum(delta) FILTER (WHERE reason = 'waste'), 0))::int AS wasted,
        coalesce(sum(delta) FILTER (WHERE reason = 'restock'), 0)::int AS restocked,
        coalesce(sum(delta) FILTER (WHERE reason = 'return'), 0)::int AS returned,
        sum(delta)::int AS net
      FROM inventory_movements
      WHERE merchant_id = ${merchantId}::uuid AND created_at >= ${from} AND created_at < ${to}
      GROUP BY product_id, variant_id
      HAVING min(inventory_movements.id::text) > ${q.cursor ?? ''}
      ORDER BY min(inventory_movements.id::text)
      LIMIT ${q.limit + 1}
    )
    SELECT m.*, p.name AS product_name, v.name AS variant_name, coalesce(v.sku, p.sku) AS sku,
      (l.quantity - coalesce(later.delta, 0))::int AS closing
    FROM moved m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN variants v ON v.id = m.variant_id
    LEFT JOIN inventory_levels l
      ON l.product_id = m.product_id AND l.variant_id IS NOT DISTINCT FROM m.variant_id
    LEFT JOIN LATERAL (
      SELECT sum(x.delta) AS delta FROM inventory_movements x
      WHERE x.product_id = m.product_id AND x.variant_id IS NOT DISTINCT FROM m.variant_id
        AND x.created_at >= ${to}
    ) later ON true
    ORDER BY m.id`;

  const sums = await tx.inventoryMovement.groupBy({
    by: ['reason'],
    where: { merchantId, createdAt: { gte: from, lt: to } },
    _sum: { delta: true },
  });
  const total = (reason: string) => sums.find((s) => s.reason === reason)?._sum.delta ?? 0;

  const page = pageOf(rows, q.limit);
  return {
    date,
    totals: unitsOf({
      sold: 0 - total('sale'),
      cancelled: total('cancel'),
      walk_in: 0 - total('walk_in'),
      wasted: 0 - total('waste'),
      restocked: total('restock'),
      returned: total('return'),
      net: sums.reduce((n, s) => n + (s._sum.delta ?? 0), 0),
    }),
    items: page.items.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      variantId: r.variant_id,
      variantName: r.variant_name,
      sku: r.sku,
      opening: r.closing === null ? null : r.closing - r.net,
      closing: r.closing,
      ...unitsOf(r),
    })),
    nextCursor: page.nextCursor,
  };
}
