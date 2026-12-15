import type { ReferralKind } from '@ebalangay/shared';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const count = z.number().int().min(1).max(1000);
const centavos = z.number().int().min(0).max(1_000_000);

/** Referral rewards (platform_settings, snake_case keys). */
export const referralSettingsSchema = z.object({
  /** For the referrer and for the new customer. */
  referralCustomerPoints: z.number().int().min(0).max(10_000),
  referralCustomerOrders: count,
  referralRiderCentavos: centavos,
  referralRiderDeliveries: count,
  referralMerchantCentavos: centavos,
  referralMerchantOrders: count,
  /** A customer can enter a code only while the account is this new. */
  referralApplyDays: count,
});
export type ReferralSettings = z.infer<typeof referralSettingsSchema>;

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  referralCustomerPoints: 50,
  referralCustomerOrders: 1,
  referralRiderCentavos: 30_000,
  referralRiderDeliveries: 10,
  referralMerchantCentavos: 50_000,
  referralMerchantOrders: 10,
  referralApplyDays: 14,
};

export const loadReferralSettings = (db: Db | Tx) =>
  loadSettings(db, referralSettingsSchema, DEFAULT_REFERRAL_SETTINGS);

export interface ReferralTerms {
  points: number;
  centavos: number;
  ordersNeeded: number;
}
export function termsOf(kind: ReferralKind, s: ReferralSettings): ReferralTerms {
  switch (kind) {
    case 'customer':
      return {
        points: s.referralCustomerPoints,
        centavos: 0,
        ordersNeeded: s.referralCustomerOrders,
      };
    case 'rider':
      return {
        points: 0,
        centavos: s.referralRiderCentavos,
        ordersNeeded: s.referralRiderDeliveries,
      };
    case 'merchant':
      return {
        points: 0,
        centavos: s.referralMerchantCentavos,
        ordersNeeded: s.referralMerchantOrders,
      };
  }
}
