export interface RowPage {
  take: number;
  skip?: number;
  cursor?: { id: string };
}

/**
 * Every matching row, `batchSize` per query (spread the page into a Prisma findMany with a
 * stable orderBy ending in id). For scans whose already-handled rows stay in the result set
 * (alerted, reminded): a single first page would let them crowd out newer rows for good.
 */
export async function allRows<T extends { id: string }>(
  batchSize: number,
  page: (p: RowPage) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  for (;;) {
    const batch = await page({
      take: batchSize,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    rows.push(...batch);
    cursor = batch.at(-1)?.id;
    if (batch.length < batchSize || !cursor) return rows;
  }
}
