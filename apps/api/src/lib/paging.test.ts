import { describe, expect, it } from 'vitest';
import { allRows, type RowPage } from './paging.js';

const table = Array.from({ length: 7 }, (_, i) => ({ id: `r${i}` }));
/** Fake findMany honouring take / skip / cursor like Prisma. */
const page = (calls: RowPage[]) => async (p: RowPage) => {
  calls.push(p);
  const from = p.cursor ? table.findIndex((r) => r.id === p.cursor?.id) + (p.skip ?? 0) : 0;
  return table.slice(from, from + p.take);
};

describe('allRows', () => {
  it('walks every page with a cursor', async () => {
    const calls: RowPage[] = [];
    expect(await allRows(3, page(calls))).toEqual(table);
    expect(calls).toEqual([
      { take: 3 },
      { take: 3, skip: 1, cursor: { id: 'r2' } },
      { take: 3, skip: 1, cursor: { id: 'r5' } },
    ]);
  });

  it('stops after an exactly full last page with one empty query', async () => {
    const calls: RowPage[] = [];
    expect(await allRows(7, page(calls))).toHaveLength(7);
    expect(calls).toHaveLength(2);
  });
});
