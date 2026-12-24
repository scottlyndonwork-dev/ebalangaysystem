import type { MerchantFlashSale } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  canJoin,
  newFlashSaleForm,
  timeLeft,
  toFlashSaleInput,
  toSaleItemsInput,
} from './flash-sales';

// 2026-12-24 09:07 in Manila.
const NOW = new Date('2026-12-24T01:07:00Z');
const turon = { id: '0192f000-0000-7000-8000-000000000003', name: 'Turon' };

describe('flash sale form', () => {
  it('runs three hours from the next quarter hour', () => {
    const f = { ...newFlashSaleForm(NOW), name: 'Lunch rush', products: [turon] };
    expect(toFlashSaleInput(f, NOW)).toEqual({
      input: {
        name: 'Lunch rush',
        description: null,
        startsAt: '2026-12-24T01:15:00.000Z',
        endsAt: '2026-12-24T04:15:00.000Z',
        discountBps: 2_000,
        productIds: [turon.id],
      },
    });
    expect(toFlashSaleInput({ ...f, products: [] }, NOW)).toEqual({ problem: 'products' });
    expect(toFlashSaleInput({ ...f, name: 'x' }, NOW)).toEqual({ problem: 'name' });
  });

  it('holds a platform sale to its minimum discount', () => {
    expect(toSaleItemsInput({ percent: '10', products: [turon] }, 1_500)).toEqual({
      problem: 'minPercent',
    });
    expect(toSaleItemsInput({ percent: '95', products: [turon] })).toEqual({ problem: 'percent' });
    expect(toSaleItemsInput({ percent: '15', products: [turon] }, 1_500)).toEqual({
      input: { discountBps: 1_500, productIds: [turon.id] },
    });
  });

  it('lets stores join until joinBy', () => {
    const sale = {
      status: 'scheduled',
      startsAt: '2026-12-24T05:00:00.000Z',
      joinBy: '2026-12-24T02:00:00.000Z',
    } as MerchantFlashSale;
    expect(canJoin(sale, NOW.getTime())).toBe(true);
    expect(canJoin(sale, Date.parse('2026-12-24T02:00:00Z'))).toBe(false);
    expect(canJoin({ ...sale, status: 'cancelled' }, NOW.getTime())).toBe(false);
  });

  it('splits the time left', () => {
    expect(timeLeft(90_061_000, 0)).toEqual({ d: 1, h: 1, m: 1, s: 1 });
    expect(timeLeft(1_000, 1_000)).toBeNull();
  });
});
