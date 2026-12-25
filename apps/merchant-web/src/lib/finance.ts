import { isApiClientError } from '@ebalangay/api-client/core';
import {
  type MerchantSettlement,
  type MerchantStatus,
  PAYOUT_STEP_UP_REASONS,
  type PayoutStepUpReason,
} from '@ebalangay/shared';

/** Finance pages, in menu order. */
export const FINANCE_TABS = ['overview', 'settlements', 'payouts', 'plan', 'ads'] as const;
export type FinanceTab = (typeof FINANCE_TABS)[number];

export const isFinanceTab = (s: string): s is FinanceTab =>
  (FINANCE_TABS as readonly string[]).includes(s);

export const financePath = (storeId: string, tab: FinanceTab): string =>
  `/s/${storeId}/finance/${tab}`;

export const FINANCE_ROWS_PER_PAGE = 20;

/** Same list as the API: before approval, payout accounts change without a sign-in code. */
const NOT_YET_APPROVED: readonly MerchantStatus[] = ['draft', 'pending_review', 'rejected'];
export const payoutChangeNeedsCode = (status: MerchantStatus): boolean =>
  !NOT_YET_APPROVED.includes(status);

/** Why the API refused a payout account change for want of two-step sign-in, if it did. */
export function stepUpReason(err: unknown): PayoutStepUpReason | null {
  if (!isApiClientError(err) || err.code !== 'FORBIDDEN') return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return PAYOUT_STEP_UP_REASONS.find((r) => r === reason) ?? null;
}

export type BreakdownKey =
  | 'gross'
  | 'commission'
  | 'fees'
  | 'refunds'
  | 'protection'
  | 'otherAdjustments'
  | 'cashCollected'
  | 'net';

/**
 * A settlement as signed lines that add up to the net. Refunds and Cancellation Protection are
 * inside adjustments, so "other" is what is left of them; commission, fees and COD cash already
 * collected are taken off.
 */
export function settlementBreakdown(
  s: MerchantSettlement,
): { key: BreakdownKey; amountCentavos: number }[] {
  const other = s.adjustmentsCentavos - s.refundsCentavos - s.cancellationProtectionCentavos;
  return [
    { key: 'gross', amountCentavos: s.grossCentavos },
    { key: 'commission', amountCentavos: 0 - s.commissionCentavos },
    { key: 'fees', amountCentavos: 0 - s.feesCentavos },
    { key: 'refunds', amountCentavos: s.refundsCentavos },
    { key: 'protection', amountCentavos: s.cancellationProtectionCentavos },
    { key: 'otherAdjustments', amountCentavos: other },
    { key: 'cashCollected', amountCentavos: 0 - s.cashCollectedCentavos },
    { key: 'net', amountCentavos: s.netPayableCentavos },
  ];
}

/**
 * Opens a signed file link in a new tab. The tab is opened before the link is fetched, so popup
 * blockers allow it; if the browser refuses anyway, the link opens here.
 */
export async function openSignedLink(getUrl: () => Promise<{ url: string }>): Promise<void> {
  const tab = window.open('', '_blank');
  try {
    const { url } = await getUrl();
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
  } catch (err) {
    tab?.close();
    throw err;
  }
}
