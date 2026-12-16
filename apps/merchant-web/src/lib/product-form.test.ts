import type { Product } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  emptyGroup,
  emptyVariant,
  moveTo,
  type ProductFormInput,
  productFormSchema,
  productFormValues,
  productInput,
  productUpdate,
  withPhotosOf,
} from './product-form';

const answers = (change: Partial<ProductFormInput> = {}): ProductFormInput => ({
  ...productFormValues(null),
  name: 'Adobo',
  basePriceCentavos: 12_000,
  ...change,
});
const problems = (v: ProductFormInput) => {
  const r = productFormSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};
const variant = (change: Partial<ProductFormInput['variants'][number]> = {}) => ({
  ...emptyVariant(),
  name: 'Large',
  priceCentavos: 9_000,
  ...change,
});
const group = (change: Partial<ProductFormInput['modifierGroups'][number]> = {}) => ({
  ...emptyGroup(),
  name: 'Sauce',
  options: [{ name: 'Toyo', priceDeltaCentavos: null, isAvailable: true }],
  ...change,
});
const saved = (change: Partial<Product> = {}) =>
  ({
    id: 'p',
    version: 4,
    trackInventory: true,
    variants: [],
    images: [],
    ...change,
  }) as unknown as Product;

describe('productFormSchema', () => {
  it('names everything that is missing at once', () => {
    expect(problems(productFormValues(null))).toEqual(['name: name', 'basePriceCentavos: price']);
  });

  it('takes prices from the variants when there are any', () => {
    expect(problems(answers({ basePriceCentavos: null, variants: [variant()] }))).toEqual([]);
    expect(problems(answers({ variants: [variant({ priceCentavos: null })] }))).toEqual([
      'variants.0.priceCentavos: price',
    ]);
  });

  it('wants the old price above the lowest price', () => {
    const tooLow = ['compareAtPriceCentavos: compareAt'];
    expect(problems(answers({ compareAtPriceCentavos: 12_000 }))).toEqual(tooLow);
    expect(problems(answers({ compareAtPriceCentavos: 12_001 }))).toEqual([]);
    expect(problems(answers({ compareAtPriceCentavos: 9_000, variants: [variant()] }))).toEqual(
      tooLow,
    );
  });

  it('refuses choices a customer could not make', () => {
    const p = (g: ReturnType<typeof group>) => problems(answers({ modifierGroups: [g] }));
    expect(p(group())).toEqual([]);
    expect(p(group({ minSelect: null }))).toEqual(['modifierGroups.0.minSelect: choices']);
    expect(p(group({ maxSelect: 0 }))).toContain('modifierGroups.0.maxSelect: choices');
    expect(p(group({ minSelect: 2, maxSelect: 2 }))).toEqual([
      'modifierGroups.0.minSelect: tooFewOptions',
    ]);
    expect(p(group({ minSelect: 1, maxSelect: 1 }))).toEqual([]);
  });
});

describe('productInput', () => {
  const send = (v: ProductFormInput, p: Product | null = null) =>
    productInput(productFormSchema.parse(v), p);

  it('sends empty texts as null and the lowest variant price as the base price', () => {
    const input = send(
      answers({
        sku: ' ',
        variants: [variant(), variant({ name: 'Small', priceCentavos: 7_000 })],
      }),
    );
    expect(input).toMatchObject({ sku: null, description: null, basePriceCentavos: 7_000 });
  });

  it('sends opening stock only for what is not counted yet', () => {
    const stock = answers({ trackInventory: true, openingStock: 8 });
    expect(send(stock).initialStock).toBe(8);
    expect(send({ ...stock, trackInventory: false })).not.toHaveProperty('initialStock');
    expect(send(stock, saved())).not.toHaveProperty('initialStock');
    expect(send(stock, saved({ trackInventory: false })).initialStock).toBe(8);

    const sizes = send(
      answers({
        trackInventory: true,
        openingStock: 8,
        variants: [
          variant({ savedId: 'v1', openingStock: 3 }),
          variant({ name: 'New', openingStock: 5 }),
        ],
      }),
      saved({ variants: [{ id: 'v1' }] as Product['variants'] }),
    );
    expect(sizes).not.toHaveProperty('initialStock');
    expect(sizes.variants?.map((v) => v.initialStock)).toEqual([undefined, 5]);
  });

  it('never mentions wholesale, so prices set elsewhere stay', () => {
    const input = productUpdate(productFormSchema.parse(answers()), saved());
    expect(input.version).toBe(4);
    expect(Object.keys(input).filter((k) => /wholesale/i.test(k))).toEqual([]);
  });
});

describe('photos', () => {
  it('follows its own version but not one that someone else raised', () => {
    const images = [{ id: 'i' }] as Product['images'];
    expect(withPhotosOf(saved(), saved({ version: 5, images }))).toMatchObject({
      version: 5,
      images,
    });
    expect(withPhotosOf(saved(), saved({ version: 6, images }))).toMatchObject({
      version: 4,
      images,
    });
  });

  it('moves an id forwards and backwards', () => {
    expect(moveTo(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  });
});
