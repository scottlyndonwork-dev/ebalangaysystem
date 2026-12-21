import type { Product } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  ALL_VARIANTS,
  emptyTier,
  tierGroups,
  tierProblems,
  toWholesaleForm,
  toWholesaleInput,
  wholesaleFormSchema,
  wholesaleTabs,
} from './wholesale';

const plain = {
  version: 3,
  basePriceCentavos: 5_000,
  variants: [],
  wholesaleEnabled: true,
  isWholesaleOnly: true,
  wholesaleTiers: [{ variantId: null, minQuantity: 10, unitPriceCentavos: 4_000 }],
} as unknown as Product;
const sized = {
  ...plain,
  variants: [
    { id: 's', name: 'Small', priceCentavos: 3_000 },
    { id: 'l', name: 'Large', priceCentavos: 6_000 },
  ],
} as unknown as Product;
const tier = (
  minQuantity: number | null,
  priceCentavos: number | null,
  variantId = ALL_VARIANTS,
) => ({ variantId, minQuantity, priceCentavos });
const problems = (p: Product, ...tiers: ReturnType<typeof tier>[]) =>
  tierProblems(p, tiers).map((x) => `${x.index} ${x.problem}`);

describe('wholesale prices', () => {
  it('wants a quantity and a price in every row', () => {
    expect(problems(plain, tier(null, null))).toEqual(['0 quantity', '0 price']);
    expect(problems(plain, tier(1, 0))).toEqual(['0 quantity', '0 price']);
    expect(problems(plain, tier(1_000_001, 4_000))).toEqual(['0 quantity']);
    expect(problems(plain, tier(2, 4_999), tier(1_000_000, 1))).toEqual([]);
  });

  it('refuses a price that does not get lower, in whatever order rows are', () => {
    expect(problems(plain, tier(10, 5_000))).toEqual(['0 notBelowRegular']);
    expect(problems(plain, tier(50, 4_000), tier(10, 4_000))).toEqual(['0 notCheaper']);
    expect(problems(plain, tier(10, 4_000), tier(10, 3_000))).toEqual([
      '0 sameQuantity',
      '1 sameQuantity',
    ]);
  });

  it('compares variants with their own price, and shared prices with the rest', () => {
    expect(problems(sized, tier(10, 4_000))).toEqual(['0 notBelowRegular']);
    expect(problems(sized, tier(10, 4_000), tier(10, 2_500, 's'))).toEqual([]);
    expect(problems(sized, tier(10, 3_000, 's'), tier(10, 5_000, 'l'))).toEqual([
      '0 notBelowRegular',
    ]);
  });

  it('checks nothing while wholesale is off', () => {
    const form = { enabled: false, only: false, tiers: [emptyTier()] };
    expect(wholesaleFormSchema(plain).safeParse(form).success).toBe(true);
    expect(wholesaleFormSchema(plain).safeParse({ ...form, enabled: true }).success).toBe(false);
  });

  it('sends variants by position, and keeps saved prices when turned off', () => {
    const form = toWholesaleForm(plain);
    expect(form).toEqual({ enabled: true, only: true, tiers: [tier(10, 4_000)] });
    expect(toWholesaleInput({ ...form, enabled: false }, plain)).toEqual({
      version: 3,
      wholesaleEnabled: false,
      isWholesaleOnly: false,
    });
    const input = toWholesaleInput({ ...form, tiers: [tier(5, 100), tier(5, 90, 'l')] }, sized);
    expect(input.wholesaleTiers).toEqual([
      { variantIndex: null, minQuantity: 5, unitPriceCentavos: 100 },
      { variantIndex: 1, minQuantity: 5, unitPriceCentavos: 90 },
    ]);
  });

  it('groups saved prices by variant, smallest quantity first', () => {
    const wholesaleTiers = [
      { variantId: 'l', minQuantity: 50, unitPriceCentavos: 1 },
      { variantId: 'l', minQuantity: 5, unitPriceCentavos: 2 },
      { variantId: null, minQuantity: 9, unitPriceCentavos: 3 },
    ];
    expect(
      tierGroups({ ...sized, wholesaleTiers }).map((g) => [
        g.variantName,
        g.tiers.map((t) => t.minQuantity),
      ]),
    ).toEqual([
      [null, [9]],
      ['Large', [5, 50]],
    ]);
  });
});

it('shows each person only the wholesale tabs they can use', () => {
  expect(wholesaleTabs(['catalog.edit', 'orders.manage'])).toEqual(['products', 'orders']);
  expect(wholesaleTabs(['orders.manage'])).toEqual(['orders']);
});
