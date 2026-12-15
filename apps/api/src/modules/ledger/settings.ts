import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const centavos = z.number().int().nonnegative();

/** Wallet and payout knobs (platform_settings rows, snake_case keys). */
export const financeSettingsSchema = z.object({
  riderCashoutMinCentavos: centavos,
  riderCashoutDailyMaxCentavos: centavos,
  riderCashoutMaxPerDay: z.number().int().nonnegative(),
  /** No cashout to a payout account younger than this. */
  payoutAccountCoolingHours: z.number().int().nonnegative(),
  /** Points expire after this long without earning or redeeming. */
  pointsInactivityMonths: z.number().int().positive(),
  /** Customer wallet (refund credit, wallet + COD). Off while checkout is COD only. */
  customerWalletEnabled: z.boolean(),
});
export type FinanceSettings = z.infer<typeof financeSettingsSchema>;

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  riderCashoutMinCentavos: 10_000,
  riderCashoutDailyMaxCentavos: 500_000,
  riderCashoutMaxPerDay: 2,
  payoutAccountCoolingHours: 24,
  pointsInactivityMonths: 12,
  customerWalletEnabled: false,
};

export const loadFinanceSettings = (db: Db | Tx): Promise<FinanceSettings> =>
  loadSettings(db, financeSettingsSchema, DEFAULT_FINANCE_SETTINGS);
