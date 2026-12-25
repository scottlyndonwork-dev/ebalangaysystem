import { PRICE_COMPARISON_MIN_STORES, type PriceComparison } from '@ebalangay/shared';
import type { Db } from '../../db.js';

/** Trigram similarity two names need to count as the same kind of item. */
export const SIMILAR_NAME = 0.5;

interface Row {
  id: string;
  name: string;
  price: bigint;
  stores: number;
  min: bigint | null;
  median: number | null;
  max: bigint | null;
}

/**
 * Other stores' products are hidden inside a merchant context, so this runs on the plain client.
 * It returns only counts and min/median/max (never which stores), each store counted once by its
 * closest-named product, and nothing at all below PRICE_COMPARISON_MIN_STORES stores.
 */
export async function priceComparison(
  db: Db,
  merchantId: string,
  productIds: readonly string[],
): Promise<PriceComparison> {
  const rows = await db.$queryRaw<Row[]>`
    WITH mine AS (
      SELECT id, name, base_price_centavos FROM products
      WHERE merchant_id = ${merchantId}::uuid AND id = ANY(${productIds}::uuid[]) AND deleted_at IS NULL
    ), peers AS (
      SELECT DISTINCT ON (mine.id, q.merchant_id) mine.id AS mine_id, q.base_price_centavos AS price
      FROM mine
      JOIN products q ON q.merchant_id <> ${merchantId}::uuid AND q.name % mine.name
      JOIN merchants m ON m.id = q.merchant_id
      WHERE similarity(q.name, mine.name) >= ${SIMILAR_NAME}
        AND q.deleted_at IS NULL AND q.archived_at IS NULL AND q.is_available AND NOT q.is_wholesale_only
        AND m.status = 'active'
        AND lower(m.city) = (SELECT lower(city) FROM merchants WHERE id = ${merchantId}::uuid)
      ORDER BY mine.id, q.merchant_id, similarity(q.name, mine.name) DESC
    )
    SELECT mine.id, mine.name, mine.base_price_centavos AS price,
      count(p.mine_id)::int AS stores,
      min(p.price)::bigint AS min,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY p.price::float8) AS median,
      max(p.price)::bigint AS max
    FROM mine LEFT JOIN peers p ON p.mine_id = mine.id
    GROUP BY mine.id, mine.name, mine.base_price_centavos`;

  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    // The order asked for; ids of other stores or deleted products drop out.
    items: [...new Set(productIds)].flatMap((id) => {
      const r = byId.get(id);
      if (!r) return [];
      const enough = r.stores >= PRICE_COMPARISON_MIN_STORES;
      return [
        {
          productId: r.id,
          name: r.name,
          yourPriceCentavos: Number(r.price),
          stores: enough ? r.stores : null,
          minCentavos: enough && r.min !== null ? Number(r.min) : null,
          medianCentavos: enough && r.median !== null ? Math.round(r.median) : null,
          maxCentavos: enough && r.max !== null ? Number(r.max) : null,
        },
      ];
    }),
  };
}
