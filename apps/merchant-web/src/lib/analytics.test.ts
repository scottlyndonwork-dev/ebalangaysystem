import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareSeries,
  comparableProductIds,
  dateKeyOf,
  dateOfKey,
  formatBps,
  peakGrid,
  percentChange,
  presetRange,
} from './analytics';

const point = (bucket: string, revenueCentavos: number) => ({
  bucket,
  revenueCentavos,
  orders: 1,
  deliveredOrders: 1,
  averagePrepMinutes: null,
});

describe('analytics helpers', () => {
  it('round-trips picker dates and adds days across months and leap years', () => {
    expect(dateKeyOf(dateOfKey('2026-12-05'))).toBe('2026-12-05');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('builds preset ranges ending today', () => {
    expect(presetRange('last7', '2026-12-25')).toEqual({ from: '2026-12-19', to: '2026-12-25' });
    expect(presetRange('last30', '2026-12-25')).toEqual({ from: '2026-11-26', to: '2026-12-25' });
    expect(presetRange('thisMonth', '2026-12-25')).toEqual({
      from: '2026-12-01',
      to: '2026-12-25',
    });
    expect(presetRange('lastMonth', '2026-03-10')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(presetRange('lastMonth', '2026-01-05')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
  });

  it('computes percent change, null when the past was zero', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(0, 0)).toBe(0);
    expect(percentChange(10, 0)).toBeNull();
    expect(formatBps(1250)).toBe('12.5%');
  });

  it('fills a 7 x 24 peak grid', () => {
    const grid = peakGrid([
      { weekday: 0, hour: 0, orders: 2 },
      { weekday: 6, hour: 23, orders: 5 },
    ]);
    expect(grid).toHaveLength(7);
    expect(grid.every((r) => r.length === 24)).toBe(true);
    expect(grid[0]?.[0]).toBe(2);
    expect(grid[6]?.[23]).toBe(5);
    expect(grid.flat().reduce((a, b) => a + b, 0)).toBe(7);
  });

  it('lines up the previous period bucket by bucket', () => {
    const rows = compareSeries(
      [point('2026-12-01', 100), point('2026-12-02', 200)],
      [point('2026-11-29', 50)],
    );
    expect(rows.map((r) => [r.bucket, r.revenue, r.previousRevenue])).toEqual([
      ['2026-12-01', 100, 50],
      ['2026-12-02', 200, null],
    ]);
  });

  it('picks existing best sellers once each', () => {
    const p = (productId: string | null) => ({
      productId,
      name: 'x',
      quantity: 1,
      revenueCentavos: 1,
    });
    const ids = comparableProductIds(
      { topProducts: { byRevenue: [p('a'), p(null), p('b')], byQuantity: [p('b'), p('c')] } },
      2,
    );
    expect(ids).toEqual(['a', 'b']);
  });
});
