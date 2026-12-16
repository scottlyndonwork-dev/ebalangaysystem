import {
  MERCHANT_PLANS,
  type MerchantPlanCode,
  merchantPlanCodeSchema,
  type MerchantPlanState,
} from '@ebalangay/shared';
import type { Tx } from '../../db.js';

const LIVE = ['trialing', 'active', 'past_due'];
/** Free plans have no billing period; far enough that nothing treats them as ended. */
const NO_END = new Date('2099-12-31T00:00:00Z');

export async function currentPlan(
  tx: Tx,
  merchantId: string,
): Promise<MerchantPlanState['current']> {
  const s = await tx.subscription.findFirst({
    where: { merchantId, status: { in: LIVE } },
    orderBy: { id: 'desc' },
  });
  const code = merchantPlanCodeSchema.safeParse(s?.plan);
  if (!s || !code.success) return null;
  return { code: code.data, status: s.status, since: s.currentPeriodStart.toISOString() };
}

/** Picking the current plan again changes nothing. */
export async function choosePlan(tx: Tx, merchantId: string, code: MerchantPlanCode) {
  // Serialises double clicks: one live plan per store.
  await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId}::uuid FOR UPDATE`;
  if ((await currentPlan(tx, merchantId))?.code === code) return;
  const plan = MERCHANT_PLANS.find((p) => p.code === code);
  if (!plan) throw new Error(`Unknown plan ${code}`);
  const now = new Date();
  await tx.subscription.updateMany({
    where: { merchantId, status: { in: LIVE } },
    data: { status: 'cancelled', cancelAt: now },
  });
  await tx.subscription.create({
    data: {
      merchantId,
      plan: code,
      status: 'active',
      priceCentavos: BigInt(plan.priceCentavos),
      currentPeriodStart: now,
      currentPeriodEnd: NO_END,
    },
  });
}
