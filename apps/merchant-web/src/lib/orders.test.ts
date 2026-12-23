import type { MerchantOrder } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  defaultHistoryDays,
  groupBoard,
  historyRange,
  isLate,
  minutesSincePlaced,
  readyBy,
} from './orders';

const T0 = Date.parse('2026-12-21T02:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

function order(id: string, o: Partial<MerchantOrder>): MerchantOrder {
  return {
    id,
    status: 'placed',
    readyAt: null,
    confirmedAt: null,
    prepTimeMinutes: null,
    placedAt: at(0),
    createdAt: at(0),
    updatedAt: at(0),
    deliveredAt: null,
    ...o,
  } as MerchantOrder;
}

describe('groupBoard', () => {
  it('puts each order in its column, oldest first', () => {
    const g = groupBoard(
      [
        order('b', { placedAt: at(5) }),
        order('a', { placedAt: at(1) }),
        order('c', { status: 'rider_assigned' }),
        order('d', { status: 'rider_at_merchant', readyAt: at(9) }),
        order('e', { status: 'on_the_way' }),
      ],
      [],
    );
    expect(g.new.map((o) => o.id)).toEqual(['a', 'b']);
    expect(g.preparing.map((o) => o.id)).toEqual(['c']);
    expect(g.ready.map((o) => o.id)).toEqual(['d']);
    expect(g.out_for_delivery.map((o) => o.id)).toEqual(['e']);
  });

  it('lists completed newest first and never shows an order twice', () => {
    const g = groupBoard(
      [order('x', { status: 'on_the_way' })],
      [
        order('old', { status: 'delivered', deliveredAt: at(10) }),
        order('x', { status: 'delivered', deliveredAt: at(30) }),
      ],
    );
    expect(g.completed.map((o) => o.id)).toEqual(['x', 'old']);
    expect(g.out_for_delivery).toEqual([]);
  });
});

describe('timing', () => {
  it('counts minutes since placing and spots late orders', () => {
    const o = order('a', { status: 'preparing', confirmedAt: at(2), prepTimeMinutes: 10 });
    expect(minutesSincePlaced(o, T0 + 7.9 * 60_000)).toBe(7);
    expect(readyBy(o)?.toISOString()).toBe(at(12));
    expect(isLate(o, T0 + 11 * 60_000)).toBe(false);
    expect(isLate(o, T0 + 13 * 60_000)).toBe(true);
    expect(isLate({ ...o, status: 'ready' }, T0 + 13 * 60_000)).toBe(false);
  });
});

describe('history days', () => {
  it('defaults to the last 30 Manila days, today included', () => {
    // 2026-12-21 23:30 Manila
    expect(defaultHistoryDays(new Date('2026-12-21T15:30:00Z'))).toEqual({
      from: '2026-11-22',
      to: '2026-12-21',
    });
  });

  it('turns whole Manila days into an API range with an open end', () => {
    expect(historyRange('2026-12-01', '2026-12-01')).toEqual({
      from: '2026-11-30T16:00:00.000Z',
      to: '2026-12-01T16:00:00.000Z',
    });
    expect(historyRange('2026-12-02', '2026-12-01')).toBeNull();
    expect(historyRange('2026-01-01', '2026-12-31')).not.toBeNull();
    expect(historyRange('2026-01-01', '2027-01-02')).toBeNull();
  });
});
