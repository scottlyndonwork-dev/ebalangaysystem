/** Which flash sale applies to a product right now. The store pays: its item just sells for less. */
import { applyBasisPoints, type Centavos, subtractCentavos } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';

export interface FlashDiscount {
  eventId: string;
  name: string;
  discountBps: number;
  endsAt: Date;
}
export type FlashLookup = (productId: string) => FlashDiscount | null;

export const flashPrice = (price: Centavos, discountBps: number): Centavos =>
  Math.max(0, subtractCentavos(price, applyBasisPoints(price, discountBps)));

/** Running by the clock; the stored status only catches up once a minute. */
export const runningAt = (now: Date) => ({
  status: { in: ['scheduled', 'live'] },
  startsAt: { lte: now },
  endsAt: { gt: now },
});

/** Best sale per product; with equal discounts, the one that lasts longer. */
export async function loadFlashDiscounts(
  db: Db | Tx,
  merchantIds: string[],
  now: Date,
): Promise<FlashLookup> {
  const rows = merchantIds.length
    ? await db.flashSaleMerchant.findMany({
        where: { merchantId: { in: merchantIds }, event: runningAt(now) },
        select: {
          productIds: true,
          discountBps: true,
          event: { select: { id: true, name: true, endsAt: true } },
        },
      })
    : [];
  const best = new Map<string, FlashDiscount>();
  for (const { event, productIds, discountBps } of rows) {
    for (const id of productIds) {
      const cur = best.get(id);
      const wins =
        !cur ||
        discountBps > cur.discountBps ||
        (discountBps === cur.discountBps && event.endsAt > cur.endsAt);
      if (wins) {
        best.set(id, { eventId: event.id, name: event.name, discountBps, endsAt: event.endsAt });
      }
    }
  }
  return (productId) => best.get(productId) ?? null;
}
