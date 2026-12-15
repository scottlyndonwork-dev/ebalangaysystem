/** Customer groups a voucher can be limited to. */
import type { VoucherSegment } from '@ebalangay/shared';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const count = z.number().int().min(1).max(1000);

export const voucherSettingsSchema = z.object({
  /** Lapsed = last delivered order longer ago than this. */
  voucherLapsedDays: count,
  /** Loyal = at least this many delivered orders within the window. */
  voucherLoyalMinOrders: count,
  voucherLoyalWindowDays: count,
});
export type VoucherSettings = z.infer<typeof voucherSettingsSchema>;
export const DEFAULT_VOUCHER_SETTINGS: VoucherSettings = {
  voucherLapsedDays: 30,
  voucherLoyalMinOrders: 5,
  voucherLoyalWindowDays: 90,
};

const DAY = 86_400_000;

/** Orders are counted at the voucher's store, or everywhere for a platform voucher. */
export async function isInSegment(
  db: Db | Tx,
  userId: string,
  segment: VoucherSegment,
  merchantId: string | null,
  now: Date,
): Promise<boolean> {
  if (segment === 'everyone') return true;
  if (segment === 'followers') {
    if (!merchantId) return false;
    return (await db.follower.count({ where: { userId, merchantId } })) > 0;
  }
  const delivered = {
    customerId: userId,
    status: 'delivered',
    ...(merchantId ? { merchantId } : {}),
  } as const;
  if (segment === 'new_customers') return (await db.order.count({ where: delivered })) === 0;

  const s = await loadSettings(db, voucherSettingsSchema, DEFAULT_VOUCHER_SETTINGS);
  if (segment === 'loyal') {
    const since = new Date(now.getTime() - s.voucherLoyalWindowDays * DAY);
    const n = await db.order.count({ where: { ...delivered, deliveredAt: { gte: since } } });
    return n >= s.voucherLoyalMinOrders;
  }
  const last = await db.order.findFirst({
    where: delivered,
    orderBy: { deliveredAt: { sort: 'desc', nulls: 'last' } },
    select: { deliveredAt: true },
  });
  const cutoff = now.getTime() - s.voucherLapsedDays * DAY;
  return !!last?.deliveredAt && last.deliveredAt.getTime() < cutoff;
}
