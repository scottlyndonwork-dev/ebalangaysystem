import type { ListProductsQuery, Product, ProductCategory } from '@ebalangay/shared';

export const CATALOG_TABS = ['products', 'categories', 'import'] as const;
export type CatalogTab = (typeof CATALOG_TABS)[number];

export const catalogPath = (storeId: string, tab: CatalogTab): string =>
  `/s/${storeId}/catalog${tab === 'products' ? '' : `/${tab}`}`;

export const newProductPath = (storeId: string): string => `/s/${storeId}/catalog/new`;
export const productPath = (storeId: string, productId: string): string =>
  `/s/${storeId}/catalog/products/${productId}`;

export const PRODUCTS_PER_PAGE = 25;

export interface CategoryGroup {
  category: ProductCategory;
  children: ProductCategory[];
}

const inOrder = (a: ProductCategory, b: ProductCategory) =>
  a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);

/** Main categories in menu order, each with its subcategories. */
export function categoryTree(categories: readonly ProductCategory[]): CategoryGroup[] {
  const sorted = [...categories].sort(inOrder);
  return sorted
    .filter((c) => !c.parentId)
    .map((category) => ({
      category,
      children: sorted.filter((c) => c.parentId === category.id),
    }));
}

/** Every category for a list to choose from; subcategories read "Drinks › Coffee". */
export const categoryOptions = (
  categories: readonly ProductCategory[],
): { value: string; label: string }[] =>
  categoryTree(categories).flatMap(({ category, children }) => [
    { value: category.id, label: category.name },
    ...children.map((c) => ({ value: c.id, label: `${category.name} › ${c.name}` })),
  ]);

/**
 * The whole menu's order after `id` is dropped on `overId`. Both must be on the same level and
 * under the same main category; null when nothing moves.
 */
export function moveCategory(
  categories: readonly ProductCategory[],
  id: string,
  overId: string,
): string[] | null {
  const find = (x: string) => categories.find((c) => c.id === x);
  const [from, to] = [find(id), find(overId)];
  if (!from || !to || id === overId || from.parentId !== to.parentId) return null;
  const tree = categoryTree(categories);
  const ids = (
    from.parentId
      ? (tree.find((g) => g.category.id === from.parentId)?.children ?? [])
      : tree.map((g) => g.category)
  ).map((c) => c.id);
  const target = ids.indexOf(overId);
  const level = ids.filter((x) => x !== id);
  level.splice(target, 0, id);

  const childIds = (g: CategoryGroup) => g.children.map((c) => c.id);
  if (from.parentId) {
    return tree.flatMap((g) => [
      g.category.id,
      ...(g.category.id === from.parentId ? level : childIds(g)),
    ]);
  }
  return level.flatMap((x) => {
    const group = tree.find((g) => g.category.id === x);
    return group ? [x, ...childIds(group)] : [x];
  });
}

/** The same categories with `sortOrder` taken from their place in `ids`. */
export const withOrder = (
  categories: readonly ProductCategory[],
  ids: readonly string[],
): ProductCategory[] => categories.map((c) => ({ ...c, sortOrder: ids.indexOf(c.id) }));

/** Lowest and highest price; they differ only between variants. */
export function priceRange(p: Product): { min: number; max: number } {
  const prices = p.variants.length ? p.variants.map((v) => v.priceCentavos) : [p.basePriceCentavos];
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export type StockState = 'untracked' | 'out' | 'low' | 'ok';

/** Units left over all variants, and whether the owner should look at it. */
export function stockOf(p: Product): { state: StockState; quantity: number } {
  if (!p.trackInventory) return { state: 'untracked', quantity: 0 };
  const levels = p.variants.length ? p.variants.map((v) => v.stock) : [p.stock];
  const quantity = levels.reduce((n, l) => n + (l?.quantity ?? 0), 0);
  const state = p.isSoldOut ? 'out' : levels.some((l) => l?.isLow) ? 'low' : 'ok';
  return { state, quantity };
}

type Sort = NonNullable<ListProductsQuery['sort']>;

/** The API's name for what the table sorts by; the menu's own order when nothing is chosen. */
export function sortParam(sorting: readonly { id: string; desc: boolean }[]): Sort {
  const [by] = sorting;
  if (by?.id === 'name') return by.desc ? 'name_desc' : 'name';
  if (by?.id === 'price') return by.desc ? 'price_desc' : 'price_asc';
  return 'menu';
}
