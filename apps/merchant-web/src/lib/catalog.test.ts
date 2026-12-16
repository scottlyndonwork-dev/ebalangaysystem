import type { Product, ProductCategory } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import {
  categoryOptions,
  categoryTree,
  moveCategory,
  priceRange,
  sortParam,
  stockOf,
  withOrder,
} from './catalog';

const cat = (id: string, sortOrder: number, parentId: string | null = null): ProductCategory => ({
  id,
  merchantId: 'm',
  parentId,
  name: id.toUpperCase(),
  sortOrder,
  isActive: true,
  productCount: 0,
});
// Menu: food (rice, soup), drinks (hot, cold, beer), sweets.
const menu = [
  cat('sweets', 9),
  cat('food', 0),
  cat('drinks', 5),
  cat('soup', 2, 'food'),
  cat('rice', 1, 'food'),
  cat('beer', 8, 'drinks'),
  cat('hot', 6, 'drinks'),
  cat('cold', 7, 'drinks'),
];

describe('categories', () => {
  it('groups subcategories under their main category, in order', () => {
    expect(categoryTree(menu).map((g) => [g.category.id, g.children.map((c) => c.id)])).toEqual([
      ['food', ['rice', 'soup']],
      ['drinks', ['hot', 'cold', 'beer']],
      ['sweets', []],
    ]);
    expect(
      categoryOptions(menu)
        .map((o) => o.label)
        .slice(0, 2),
    ).toEqual(['FOOD', 'FOOD › RICE']);
  });

  it('moves a main category with its subcategories', () => {
    const ids = moveCategory(menu, 'sweets', 'food') ?? [];
    expect(ids).toEqual(['sweets', 'food', 'rice', 'soup', 'drinks', 'hot', 'cold', 'beer']);
    expect(categoryTree(withOrder(menu, ids))[0]?.category.id).toBe('sweets');
  });

  it('moves a subcategory down within its own main category', () => {
    expect(moveCategory(menu, 'hot', 'beer')).toEqual([
      ...['food', 'rice', 'soup'],
      ...['drinks', 'cold', 'beer', 'hot'],
      'sweets',
    ]);
  });

  it('refuses moves that change level or parent, and moves to the same place', () => {
    expect(moveCategory(menu, 'hot', 'rice')).toBeNull();
    expect(moveCategory(menu, 'hot', 'food')).toBeNull();
    expect(moveCategory(menu, 'food', 'food')).toBeNull();
  });
});

describe('products', () => {
  const level = (quantity: number, isLow = false) => ({
    quantity,
    lowStockThreshold: 5,
    isLow,
    isSoldOut: quantity === 0,
  });
  const product = (p: object) =>
    ({ basePriceCentavos: 100, variants: [], trackInventory: true, ...p }) as unknown as Product;

  it('takes price and stock from the variants when there are any', () => {
    const p = product({
      variants: [
        { priceCentavos: 900, stock: level(0) },
        { priceCentavos: 500, stock: level(3, true) },
      ],
      isSoldOut: false,
    });
    expect(priceRange(p)).toEqual({ min: 500, max: 900 });
    expect(stockOf(p)).toEqual({ state: 'low', quantity: 3 });
    expect(priceRange(product({}))).toEqual({ min: 100, max: 100 });
  });

  it('tells sold out from not counted', () => {
    expect(stockOf(product({ stock: level(0, true), isSoldOut: true })).state).toBe('out');
    expect(stockOf(product({ trackInventory: false })).state).toBe('untracked');
    expect(stockOf(product({ stock: level(50) }))).toEqual({ state: 'ok', quantity: 50 });
  });

  it('sorts by what the API offers', () => {
    expect(sortParam([])).toBe('menu');
    expect(sortParam([{ id: 'name', desc: true }])).toBe('name_desc');
    expect(sortParam([{ id: 'price', desc: false }])).toBe('price_asc');
  });
});
