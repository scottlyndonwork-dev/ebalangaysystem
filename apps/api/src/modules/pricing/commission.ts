import type { Db, Tx } from '../../db.js';
import type { BusinessType } from '../../generated/prisma/client.js';
import type { PricingSettings } from './settings.js';

/** Commission rate for online orders: the store's own rate, else its store type's, else the default. */
export async function resolveCommissionBps(
  db: Db | Tx,
  merchant: { businessType: BusinessType; commissionBps: number | null },
  settings: Pick<PricingSettings, 'defaultCommissionBps'>,
): Promise<number> {
  if (merchant.commissionBps !== null) return merchant.commissionBps;
  const rule = await db.commissionRule.findUnique({
    where: { businessType: merchant.businessType },
    select: { commissionBps: true },
  });
  return rule?.commissionBps ?? settings.defaultCommissionBps;
}
