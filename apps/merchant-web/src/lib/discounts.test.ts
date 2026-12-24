import type { Discount } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { discountChanges, discountForm, newDiscountForm, toDiscountInput } from './discounts';

// 2026-12-24 09:07 in Manila.
const NOW = new Date('2026-12-24T01:07:00Z');
const valid = { ...newDiscountForm(NOW), name: 'Payday treat' };

describe('discount form', () => {
  it('starts at the next quarter hour and runs a week', () => {
    expect(newDiscountForm(NOW)).toMatchObject({
      startDate: '2026-12-24',
      startTime: '09:15',
      endDate: '2026-12-31',
      endTime: '23:59',
    });
  });

  it('turns Manila times and percentages into the API input', () => {
    expect(toDiscountInput({ ...valid, percent: '12.5' }, NOW)).toEqual({
      input: {
        name: 'Payday treat',
        scope: 'store',
        productIds: [],
        percentBps: 1_250,
        amountCentavos: null,
        startsAt: '2026-12-24T01:15:00.000Z',
        endsAt: '2026-12-31T15:59:00.000Z',
      },
    });
    const amount = toDiscountInput({ ...valid, kind: 'amount', amount: 2_500 }, NOW);
    expect(amount).toMatchObject({ input: { percentBps: null, amountCentavos: 2_500 } });
  });

  it('names the first problem', () => {
    const problem = (over: object) =>
      (toDiscountInput({ ...valid, ...over }, NOW) as { problem?: string }).problem;
    expect(problem({ name: 'ab' })).toBe('name');
    expect(problem({ percent: '95' })).toBe('percent');
    expect(problem({ percent: '0.5' })).toBe('percent');
    expect(problem({ kind: 'amount', amount: null })).toBe('amount');
    expect(problem({ scope: 'products' })).toBe('products');
    expect(problem({ endDate: '2026-12-20' })).toBe('past');
    expect(problem({ endDate: '2026-12-24', endTime: '09:10' })).toBe('window');
    expect(problem({ startDate: 'nope' })).toBe('window');
  });

  it('sends only changes, and only name and end once running', () => {
    const d: Discount = {
      id: '0198c8f0-0000-7000-8000-000000000001',
      merchantId: '0198c8f0-0000-7000-8000-000000000002',
      name: 'Payday treat',
      scope: 'store',
      productIds: [],
      products: [],
      percentBps: 1_000,
      amountCentavos: null,
      startsAt: '2026-12-24T01:15:00.000Z',
      endsAt: '2026-12-31T15:59:00.000Z',
      status: 'scheduled',
      createdAt: '2026-12-24T01:07:00.000Z',
      stats: { orders: 0, units: 0, savedCentavos: 0 },
    };
    const form = discountForm(d);
    expect(form).toMatchObject({ percent: '10', startTime: '09:15', endTime: '23:59' });
    const out = toDiscountInput({ ...form, kind: 'amount', amount: 500, endTime: '22:00' }, NOW);
    if (!('input' in out)) throw new Error(out.problem);
    expect(discountChanges(d, out.input)).toEqual({
      endsAt: '2026-12-31T14:00:00.000Z',
      percentBps: null,
      amountCentavos: 500,
    });
    expect(discountChanges({ ...d, status: 'live' }, out.input)).toEqual({
      endsAt: '2026-12-31T14:00:00.000Z',
    });
  });
});
