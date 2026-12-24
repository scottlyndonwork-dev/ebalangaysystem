import type { MerchantVoucher } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  newVoucherForm,
  toVoucherInput,
  voucherChanges,
  voucherForm,
  voucherState,
} from './vouchers';

// 2026-12-24 09:07 in Manila.
const NOW = new Date('2026-12-24T01:07:00Z');
const valid = { ...newVoucherForm(NOW), code: 'merienda20', title: '20 off', amount: 2_000 };

const voucher = (over: Partial<MerchantVoucher> = {}): MerchantVoucher =>
  ({
    id: '0192f000-0000-7000-8000-000000000001',
    code: 'MERIENDA20',
    title: '20 off',
    description: null,
    funding: 'merchant',
    merchantId: '0192f000-0000-7000-8000-000000000002',
    minSpendCentavos: 0,
    startsAt: '2026-12-24T00:00:00.000Z',
    endsAt: '2026-12-31T15:59:00.000Z',
    usageLimit: 10,
    perUserLimit: 1,
    usedCount: 0,
    segment: 'everyone',
    isPublic: true,
    isActive: true,
    discountType: 'fixed',
    amountCentavos: 2_000,
    stats: { orders: 0, customers: 0, discountCentavos: 0, salesCentavos: 0 },
    ...over,
  }) as MerchantVoucher;

describe('voucher form', () => {
  it('upper-cases the code and builds each kind of discount', () => {
    const out = toVoucherInput(valid, NOW);
    expect(out).toMatchObject({
      input: {
        code: 'MERIENDA20',
        discountType: 'fixed',
        amountCentavos: 2_000,
        startsAt: '2026-12-24T01:15:00.000Z',
        endsAt: '2027-01-23T15:59:00.000Z',
        usageLimit: null,
        perUserLimit: 1,
        minSpendCentavos: 0,
      },
    });
    expect(
      toVoucherInput({ ...valid, kind: 'percent', percent: '15', maxDiscount: 5_000 }, NOW),
    ).toMatchObject({
      input: { discountType: 'percent', percentBps: 1_500, maxDiscountCentavos: 5_000 },
    });
    expect(toVoucherInput({ ...valid, kind: 'free_delivery' }, NOW)).toMatchObject({
      input: { discountType: 'free_delivery', maxDiscountCentavos: null },
    });
  });

  it.each([
    ['a code with spaces', { code: 'A B C' }, 'code'],
    ['a short title', { title: 'x' }, 'title'],
    ['no amount', { amount: null }, 'amount'],
    ['a bad percent', { kind: 'percent' as const, percent: '0' }, 'percent'],
    ['no per-user limit', { perUserLimit: null }, 'perUser'],
    ['an end before the start', { endDate: '2026-12-23' }, 'window'],
  ])('reports %s', (_n, over, problem) => {
    expect(toVoucherInput({ ...valid, ...over }, NOW)).toEqual({ problem });
  });

  it('sends only what may change', () => {
    const v = voucher();
    expect(voucherChanges(v, voucherForm(v))).toEqual({});
    expect(
      voucherChanges(v, { ...voucherForm(v), title: 'Twenty off', usageLimit: null, amount: 1 }),
    ).toEqual({ title: 'Twenty off', usageLimit: null });
  });

  it('says what the customer sees', () => {
    expect(voucherState(voucher(), NOW)).toBe('running');
    expect(voucherState(voucher({ isActive: false }), NOW)).toBe('paused');
    expect(voucherState(voucher({ usedCount: 10 }), NOW)).toBe('usedUp');
    expect(voucherState(voucher({ startsAt: '2026-12-25T00:00:00.000Z' }), NOW)).toBe('scheduled');
    expect(voucherState(voucher({ endsAt: '2026-12-24T01:00:00.000Z' }), NOW)).toBe('ended');
  });
});
