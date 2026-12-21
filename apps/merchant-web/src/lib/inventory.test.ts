import { updateStockInputSchema } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  alertFormSchema,
  signed,
  STOCK_REASONS,
  stockAfter,
  stockFormSchema,
  type StockReason,
  toAlertInput,
  toStockInput,
} from './inventory';

const problem = (reason: StockReason, count: number | null) =>
  stockFormSchema.safeParse({ reason, count, note: '' }).error?.issues[0]?.message;

describe('stock changes', () => {
  it('takes out, adds or sets by reason', () => {
    const changes = STOCK_REASONS.map((reason) => {
      const input = toStockInput({ reason, count: 4, note: '' }, null);
      expect(updateStockInputSchema.safeParse(input).success, reason).toBe(true);
      return [reason, input.mode, input.quantity, stockAfter(reason, 4, 10)];
    });
    expect(changes).toEqual([
      ['restock', 'adjust', 4, 14],
      ['walk_in', 'adjust', -4, 6],
      ['waste', 'adjust', -4, 6],
      ['return', 'adjust', 4, 14],
      ['adjustment', 'set', 4, 4],
    ]);
  });

  it('accepts 0 only as a counted number', () => {
    expect(problem('adjustment', 0)).toBeUndefined();
    expect(problem('adjustment', null)).toBe('counted');
    expect(problem('restock', 0)).toBe('count');
    expect(problem('waste', null)).toBe('count');
    expect(problem('restock', 1_000_001)).toBe('tooMany');
  });

  it('changes an alert level without moving stock', () => {
    expect(updateStockInputSchema.parse(toAlertInput(0, null))).toMatchObject({
      mode: 'adjust',
      quantity: 0,
      lowStockThreshold: 0,
    });
    expect(alertFormSchema.safeParse({ level: 0 }).success).toBe(true);
    expect(alertFormSchema.safeParse({ level: null }).error?.issues[0]?.message).toBe('counted');
  });

  it('shows the direction of a change', () => {
    expect([5, -3, 0].map(signed)).toEqual(['+5', '−3', '0']);
  });
});
