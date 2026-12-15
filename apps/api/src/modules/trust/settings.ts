import { DeliveryFailReason } from '@ebalangay/shared';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const score = z.number().int().min(0).max(100);
const centavos = z.number().int().min(0);
const days = z.number().int().min(1).max(730);
const count = z.number().int().min(1).max(1000);

/** Trust Scores of customers and stores, and cash limits (platform_settings, snake_case keys). */
export const trustSettingsSchema = z.object({
  customerTrustWindowDays: days,
  /** Fewer finished orders than this keeps the neutral score. */
  customerTrustMinOrders: count,
  /** Below: the low cash limit. At or above `High`: the high one. */
  customerTrustNormalMin: score,
  customerTrustHighMin: score,
  merchantTrustWindowDays: days,
  merchantTrustMinOrders: count,
  /** Account age that earns the full tenure share. */
  trustTenureDays: days,
  codLimitLowCentavos: centavos,
  codLimitNormalCentavos: centavos,
  codLimitHighCentavos: centavos,
  /** This many failed deliveries that were the customer's fault within the window block cash. */
  codBlockFailures: count,
  codBlockWindowDays: days,
});
export type TrustSettings = z.infer<typeof trustSettingsSchema>;

export const DEFAULT_TRUST_SETTINGS: TrustSettings = {
  customerTrustWindowDays: 180,
  customerTrustMinOrders: 3,
  customerTrustNormalMin: 50,
  customerTrustHighMin: 85,
  merchantTrustWindowDays: 90,
  merchantTrustMinOrders: 10,
  trustTenureDays: 180,
  codLimitLowCentavos: 100_000,
  codLimitNormalCentavos: 300_000,
  codLimitHighCentavos: 500_000,
  codBlockFailures: 3,
  codBlockWindowDays: 90,
};

export const loadTrustSettings = (db: Db | Tx) =>
  loadSettings(db, trustSettingsSchema, DEFAULT_TRUST_SETTINGS);

export const CUSTOMER_FAULT: DeliveryFailReason[] = [
  DeliveryFailReason.CUSTOMER_UNREACHABLE,
  DeliveryFailReason.CUSTOMER_REFUSED,
  DeliveryFailReason.WRONG_ADDRESS,
];
/** Includes reports an admin didn't accept (see decideFailurePay). */
export const RIDER_FAULT: DeliveryFailReason[] = [
  DeliveryFailReason.ITEM_DAMAGED,
  DeliveryFailReason.OTHER,
];
