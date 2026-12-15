import type { WalletOwnerType } from '../../generated/prisma/client.js';
import { PLATFORM_OWNER_ID } from '../../lib/constants.js';

/** Platform ledger accounts (`wallets.purpose`). They mirror outside money, so they may go negative. */
export const PlatformAccount = {
  /** Cash and bank money the platform holds. */
  CASH_CLEARING: 'cash_clearing',
  REVENUE: 'revenue',
  /** COD cash riders collected and have not handed in. */
  COD_RECEIVABLE: 'cod_receivable',
  /** Payouts requested but not yet sent. */
  PAYOUTS_CLEARING: 'payouts_clearing',
  /** Platform-funded vouchers, points and refunds. */
  PROMO_EXPENSE: 'promo_expense',
} as const;
export type PlatformAccount = (typeof PlatformAccount)[keyof typeof PlatformAccount];

export interface LedgerAccount {
  ownerType: WalletOwnerType;
  ownerId: string;
  purpose: string;
}

export const platformAccount = (purpose: PlatformAccount): LedgerAccount => ({
  ownerType: 'platform',
  ownerId: PLATFORM_OWNER_ID,
  purpose,
});

/** Main wallet of a customer (user id), rider (rider id) or merchant (merchant id). */
export const ownerAccount = (
  ownerType: Exclude<WalletOwnerType, 'platform'>,
  ownerId: string,
): LedgerAccount => ({ ownerType, ownerId, purpose: 'main' });
