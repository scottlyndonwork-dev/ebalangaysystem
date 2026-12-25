import { ApiClientError } from '@ebalangay/api-client/core';
import type { MerchantSettlement } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  financePath,
  isFinanceTab,
  payoutChangeNeedsCode,
  settlementBreakdown,
  stepUpReason,
} from './finance';

const settlement: MerchantSettlement = {
  id: '00000000-0000-4000-8000-000000000001',
  payeeType: 'merchant',
  payeeId: '00000000-0000-4000-8000-000000000002',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-07',
  orderCount: 12,
  grossCentavos: 100_000,
  commissionCentavos: 10_000,
  feesCentavos: 500,
  cashCollectedCentavos: 0,
  // Refund -3,000 + protection 2,000 + a -250 correction.
  adjustmentsCentavos: -1_250,
  refundsCentavos: -3_000,
  cancellationProtectionCentavos: 2_000,
  netPayableCentavos: 88_250,
  status: 'closed',
  payout: null,
  paidAt: null,
  createdAt: '2026-12-08T00:00:00.000Z',
};

describe('finance', () => {
  it('knows its tabs', () => {
    expect(isFinanceTab('payouts')).toBe(true);
    expect(isFinanceTab('wallet')).toBe(false);
    expect(financePath('abc', 'plan')).toBe('/s/abc/finance/plan');
  });

  it('splits adjustments into refunds, protection and the rest, adding up to the net', () => {
    const lines = settlementBreakdown(settlement);
    expect(Object.fromEntries(lines.map((l) => [l.key, l.amountCentavos]))).toEqual({
      gross: 100_000,
      commission: -10_000,
      fees: -500,
      refunds: -3_000,
      protection: 2_000,
      otherAdjustments: -250,
      cashCollected: 0,
      net: 88_250,
    });
    const beforeNet = lines.slice(0, -1).reduce((sum, l) => sum + l.amountCentavos, 0);
    expect(beforeNet).toBe(settlement.netPayableCentavos);
  });

  it('asks for a sign-in code only once the store is approved', () => {
    expect(payoutChangeNeedsCode('draft')).toBe(false);
    expect(payoutChangeNeedsCode('pending_review')).toBe(false);
    expect(payoutChangeNeedsCode('active')).toBe(true);
    expect(payoutChangeNeedsCode('suspended')).toBe(true);
  });

  it('reads why a payout change needs two-step sign-in', () => {
    const forbidden = (reason: string) =>
      new ApiClientError('FORBIDDEN', 'no', 403, { reason }, undefined);
    expect(stepUpReason(forbidden('two_factor_required'))).toBe('two_factor_required');
    expect(stepUpReason(forbidden('two_factor_code_required'))).toBe('two_factor_code_required');
    expect(stepUpReason(forbidden('owner_only'))).toBeNull();
    expect(stepUpReason(new ApiClientError('OTP_INVALID', 'no', 400))).toBeNull();
    expect(stepUpReason(new Error('x'))).toBeNull();
  });
});
