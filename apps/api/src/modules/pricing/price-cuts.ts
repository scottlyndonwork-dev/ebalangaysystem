/**
 * Flash sales and store discounts. The store pays for both: its item just sells for less. They
 * never add up: the customer gets the lowest price, and on a tie the flash sale is the one shown.
 */
import { type Centavos, storeDiscountPrice } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import { type FlashDiscount, flashPrice, loadFlashDiscounts } from '../flash-sales/pricing.js';

export interface StoreDiscountCut {
  discountId: string;
  name: string;
  percentBps: number | null;
  amountCentavos: Centavos | null;
  endsAt: Date;
}

export interface PriceCuts {
  flash: FlashDiscount | null;
  /** Every running discount on the item; which is best depends on the price. */
  discounts: StoreDiscountCut[];
}
export type CutsLookup = (product: { id: string; merchantId: string }) => PriceCuts;

type FlashIn = { eventId: string; discountBps: number };
type DiscountIn = Pick<StoreDiscountCut, 'discountId' | 'percentBps' | 'amountCentavos'>;

export interface BestCut<F extends FlashIn = FlashIn, D extends DiscountIn = DiscountIn> {
  price: Centavos;
  flash: F | null;
  discount: D | null;
}

/** Lowest sale price for a unit price; null when nothing applies. */
export function bestCut<F extends FlashIn, D extends DiscountIn>(
  price: Centavos,
  flash: F | null | undefined,
  discounts: readonly D[] | undefined,
): BestCut<F, D> | null {
  let best: BestCut<F, D> | null = flash
    ? { price: flashPrice(price, flash.discountBps), flash, discount: null }
    : null;
  for (const d of discounts ?? []) {
    const p = storeDiscountPrice(price, d);
    if (!best || p < best.price) best = { price: p, flash: null, discount: d };
  }
  return best;
}

/** Running by the clock; the stored status only catches up once a minute. */
const runningAt = (now: Date) => ({
  status: { in: ['scheduled', 'live'] },
  startsAt: { lte: now },
  endsAt: { gt: now },
});

export async function loadPriceCuts(
  db: Db | Tx,
  merchantIds: string[],
  now: Date,
): Promise<CutsLookup> {
  // Sequential: callers may pass a transaction, which is one connection.
  const flashOf = await loadFlashDiscounts(db, merchantIds, now);
  const rows = merchantIds.length
    ? await db.discount.findMany({
        where: { merchantId: { in: merchantIds }, ...runningAt(now) },
        select: {
          id: true,
          merchantId: true,
          name: true,
          scope: true,
          productIds: true,
          percentBps: true,
          amountCentavos: true,
          endsAt: true,
        },
      })
    : [];
  const storeWide = new Map<string, StoreDiscountCut[]>();
  const byProduct = new Map<string, StoreDiscountCut[]>();
  const push = (m: Map<string, StoreDiscountCut[]>, k: string, v: StoreDiscountCut) =>
    m.set(k, [...(m.get(k) ?? []), v]);
  for (const r of rows) {
    const cut: StoreDiscountCut = {
      discountId: r.id,
      name: r.name,
      percentBps: r.percentBps,
      amountCentavos: r.amountCentavos === null ? null : Number(r.amountCentavos),
      endsAt: r.endsAt,
    };
    if (r.scope === 'store') push(storeWide, r.merchantId, cut);
    else for (const id of r.productIds) push(byProduct, id, cut);
  }
  return (p) => ({
    flash: flashOf(p.id),
    discounts: [...(storeWide.get(p.merchantId) ?? []), ...(byProduct.get(p.id) ?? [])],
  });
}
