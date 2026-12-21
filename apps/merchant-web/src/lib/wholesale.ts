import type {
  Centavos,
  MerchantPermission,
  OrderStatus,
  Product,
  UpdateProductInput,
} from '@ebalangay/shared';
import { z } from 'zod';

export const WHOLESALE_TABS = ['products', 'orders'] as const;
export type WholesaleTab = (typeof WHOLESALE_TABS)[number];
const TAB_PERMISSION: Record<WholesaleTab, MerchantPermission> = {
  products: 'catalog.edit',
  orders: 'orders.manage',
};

/** The tabs this person may use. The API checks the same permissions. */
export const wholesaleTabs = (permissions: readonly MerchantPermission[]): WholesaleTab[] =>
  WHOLESALE_TABS.filter((tab) => permissions.includes(TAB_PERMISSION[tab]));

export const wholesalePath = (storeId: string, tab: WholesaleTab): string =>
  `/s/${storeId}/wholesale${tab === 'products' ? '' : `/${tab}`}`;

export const WHOLESALE_ROWS_PER_PAGE = 25;
export const MAX_TIERS = 20;
/** `variantId` of prices for every variant without prices of its own. */
export const ALL_VARIANTS = 'all';

const tierSchema = z.object({
  variantId: z.string(),
  minQuantity: z.number().int().nullable(),
  priceCentavos: z.number().int().nullable(),
});
type TierForm = z.output<typeof tierSchema>;

export type TierProblem = 'quantity' | 'price' | 'sameQuantity' | 'notCheaper' | 'notBelowRegular';
interface FoundProblem {
  index: number;
  field: 'minQuantity' | 'priceCentavos';
  problem: TierProblem;
}

type Priced = Pick<Product, 'basePriceCentavos' | 'variants'>;

/** Lowest regular price these tiers replace; null when every variant has tiers of its own. */
function regularPrice(p: Priced, variantId: string, tiers: readonly TierForm[]): Centavos | null {
  if (!p.variants.length) return p.basePriceCentavos;
  const own = new Set(tiers.map((t) => t.variantId));
  const prices = p.variants
    .filter((v) => (variantId === ALL_VARIANTS ? !own.has(v.id) : v.id === variantId))
    .map((v) => v.priceCentavos);
  return prices.length ? Math.min(...prices) : null;
}

/** Buying more must make each one cheaper: than a smaller quantity, and than the regular price. */
export function tierProblems(p: Priced, tiers: readonly TierForm[]): FoundProblem[] {
  return tiers.flatMap((tier, index) => {
    const { variantId, minQuantity: quantity, priceCentavos: price } = tier;
    const others = tiers.filter((o, i) => i !== index && o.variantId === variantId);
    const found: FoundProblem[] = [];
    if (quantity === null || quantity < 2 || quantity > 1_000_000) {
      found.push({ index, field: 'minQuantity', problem: 'quantity' });
    } else if (others.some((o) => o.minQuantity === quantity)) {
      found.push({ index, field: 'minQuantity', problem: 'sameQuantity' });
    }
    if (!price) return [...found, { index, field: 'priceCentavos', problem: 'price' }];
    const regular = regularPrice(p, variantId, tiers);
    const smaller = others.filter(
      (o) => quantity !== null && o.minQuantity !== null && o.minQuantity < quantity,
    );
    if (regular !== null && price >= regular) {
      found.push({ index, field: 'priceCentavos', problem: 'notBelowRegular' });
    } else if (smaller.some((o) => o.priceCentavos !== null && price >= o.priceCentavos)) {
      found.push({ index, field: 'priceCentavos', problem: 'notCheaper' });
    }
    return found;
  });
}

export const wholesaleFormSchema = (p: Priced) =>
  z
    .object({ enabled: z.boolean(), only: z.boolean(), tiers: z.array(tierSchema) })
    .superRefine(({ enabled, tiers }, ctx) => {
      if (!enabled) return;
      for (const { index, field, problem } of tierProblems(p, tiers)) {
        ctx.addIssue({ code: 'custom', path: ['tiers', index, field], message: problem });
      }
    });
export type WholesaleForm = z.output<ReturnType<typeof wholesaleFormSchema>>;

export const emptyTier = (): TierForm => ({
  variantId: ALL_VARIANTS,
  minQuantity: null,
  priceCentavos: null,
});

export const toWholesaleForm = (p: Product): WholesaleForm => ({
  enabled: p.wholesaleEnabled,
  only: p.isWholesaleOnly,
  tiers: p.wholesaleTiers.length
    ? p.wholesaleTiers.map((t) => ({
        variantId: t.variantId ?? ALL_VARIANTS,
        minQuantity: t.minQuantity,
        priceCentavos: t.unitPriceCentavos,
      }))
    : [emptyTier()],
});

/** For a form that passed its schema. Turning wholesale off leaves the saved prices alone. */
export function toWholesaleInput(form: WholesaleForm, p: Product): UpdateProductInput {
  const { version } = p;
  if (!form.enabled) return { version, wholesaleEnabled: false, isWholesaleOnly: false };
  return {
    version,
    wholesaleEnabled: true,
    isWholesaleOnly: form.only,
    wholesaleTiers: form.tiers.map((t) => {
      const index = p.variants.findIndex((v) => v.id === t.variantId);
      return {
        variantIndex: index < 0 ? null : index,
        minQuantity: t.minQuantity ?? 0,
        unitPriceCentavos: t.priceCentavos ?? 0,
      };
    }),
  };
}

/** Saved prices to read: those for all variants first, then variant by variant. */
export function tierGroups(
  p: Pick<Product, 'variants' | 'wholesaleTiers'>,
): { variantId: string | null; variantName: string | null; tiers: Product['wholesaleTiers'] }[] {
  return [{ id: null, name: null }, ...p.variants]
    .map((v) => ({
      variantId: v.id,
      variantName: v.name,
      tiers: p.wholesaleTiers
        .filter((t) => t.variantId === v.id)
        .sort((a, b) => a.minQuantity - b.minQuantity),
    }))
    .filter((g) => g.tiers.length);
}

/** Order statuses as a store thinks of them. */
export const ORDER_GROUPS = {
  new: ['placed'],
  active: [
    'confirmed',
    'preparing',
    'ready',
    'rider_assigned',
    'rider_at_merchant',
    'picked_up',
    'on_the_way',
    'rider_nearby',
  ],
  delivered: ['delivered'],
  ended: ['cancelled', 'failed'],
} as const satisfies Record<string, readonly OrderStatus[]>;
export type OrderGroup = keyof typeof ORDER_GROUPS;
export const ORDER_GROUP_NAMES = Object.keys(ORDER_GROUPS) as OrderGroup[];
