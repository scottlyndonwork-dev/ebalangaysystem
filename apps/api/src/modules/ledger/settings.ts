import { dateKeySchema } from '@ebalangay/shared';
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
  /** COD cash held longer than this blocks cashouts. */
  codOverdueHours: z.number().int().positive(),
  /** Hours between a store's settlements, and the shorter wait for a high Trust Score. */
  settlementIntervalHours: z.number().int().positive(),
  settlementFastIntervalHours: z.number().int().positive(),
  settlementFastTrustMin: z.number().int().min(0).max(100),
  /** Smaller amounts roll into the next settlement. */
  settlementMinCentavos: centavos.positive(),
  /** Manila dates banks are closed, besides weekends; bank payouts skip them. */
  bankHolidays: z.array(dateKeySchema),
  /** Failed deliveries a rider is paid for without a review, within the last so many days. */
  failedDeliveryAutoPayMax: z.number().int().nonnegative(),
  failedDeliveryWindowDays: z.number().int().positive(),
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
  codOverdueHours: 24,
  settlementIntervalHours: 24,
  settlementFastIntervalHours: 12,
  settlementFastTrustMin: 80,
  settlementMinCentavos: 10_000,
  bankHolidays: [],
  failedDeliveryAutoPayMax: 3,
  failedDeliveryWindowDays: 7,
  pointsInactivityMonths: 12,
  customerWalletEnabled: false,
};

export const loadFinanceSettings = (db: Db | Tx): Promise<FinanceSettings> =>
  loadSettings(db, financeSettingsSchema, DEFAULT_FINANCE_SETTINGS);
