import { z } from 'zod';
import { businessTypeSchema } from '../enums.js';
import {
  dietaryTagSchema,
  modifierGroupSchema,
  productImageSchema,
  wholesaleTierSchema,
} from './catalog.js';
import {
  cursorPageQuerySchema,
  cursorPageSchema,
  idSchema,
  latLngSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
  urlSchema,
} from './common.js';
import {
  holidayClosureSchema,
  merchantSummarySchema,
  storeHoursSlotSchema,
  storeTagSchema,
} from './merchant.js';

/** "Budget" filter: the store sells something at or under ₱100. */
export const BUDGET_PRICE_CENTAVOS = 10_000;

/** Customer location; browse is always relative to it (nearby stores in the customer's zone). */
export const nearSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

/** "vegan,halal" or repeated ?dietary= params. */
const dietaryListSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
  z.array(dietaryTagSchema).min(1).max(7),
);

const searchTextSchema = z.string().trim().min(1).max(100);

/** Filters on what a store sells; combined, one product must satisfy all of them. */
const productFiltersSchema = z.object({
  dietary: dietaryListSchema.optional(),
  /** Has an item at or under BUDGET_PRICE_CENTAVOS. */
  budget: z.stringbool().optional(),
  /** Has the item (q) — or anything, without q — in stock right now. */
  inStock: z.stringbool().optional(),
});

// ------------------------------------------------------------------ stores

export const storeSortSchema = z.enum(['distance', 'rating', 'prep_time']);
export type StoreSort = z.infer<typeof storeSortSchema>;

export const browseStoresQuerySchema = cursorPageQuerySchema
  .extend(nearSchema.shape)
  .extend(productFiltersSchema.shape)
  .extend({
    /** Store name (typo tolerant) or something it sells. */
    q: searchTextSchema.optional(),
    businessType: businessTypeSchema.optional(),
    /** Store tag slug, e.g. "milk-tea". */
    tag: z
      .string()
      .regex(/^[a-z0-9-]{1,60}$/)
      .optional(),
    openNow: z.stringbool().optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    verified: z.stringbool().optional(),
    freeDelivery: z.stringbool().optional(),
    sort: storeSortSchema.default('distance'),
  });
export type BrowseStoresQuery = z.input<typeof browseStoresQuerySchema>;

export const storeListSchema = cursorPageSchema(merchantSummarySchema).extend({
  /** The customer's delivery zone; null = location not serviceable (items is empty). */
  zoneId: idSchema.nullable(),
});
export type StoreList = z.infer<typeof storeListSchema>;

/** Optional ?lat&lng on store pages, for distance. */
export const storeLocationQuerySchema = nearSchema
  .partial()
  .refine(
    (v) => (v.lat === undefined) === (v.lng === undefined),
    'Send both lat and lng, or neither',
  );

/** Public store page. */
export const publicStoreSchema = merchantSummarySchema.extend({
  description: z.string().nullable(),
  addressLine: z.string(),
  barangay: z.string(),
  city: z.string(),
  location: latLngSchema,
  pauseMessage: z.string().nullable(),
  deliveryRadiusM: z.number().int().positive(),
  advanceOrderHours: z.number().int().nonnegative(),
  avgResponseSeconds: z.number().int().nonnegative().nullable(),
  followerCount: z.number().int().nonnegative(),
  tags: z.array(storeTagSchema),
  weekly: z.array(storeHoursSlotSchema),
  /** Today and later. */
  holidays: z.array(holidayClosureSchema),
});
export type PublicStore = z.infer<typeof publicStoreSchema>;

export const publicCategorySchema = z.object({
  id: idSchema,
  /** Set on subcategories; the parent is always in the list too. */
  parentId: idSchema.nullable(),
  name: z.string(),
  sortOrder: z.number().int(),
  /** Products visible on the menu right now, subcategories included. */
  productCount: z.number().int().positive(),
});
export type PublicCategory = z.infer<typeof publicCategorySchema>;

// ------------------------------------------------------------------ products

/** Menu / search result card. */
/** The running flash sale an item is in; null when it sells at its normal price. */
export const itemFlashSaleSchema = z.object({
  id: idSchema,
  name: z.string(),
  discountBps: z.number().int(),
  endsAt: timestampSchema,
});
export type ItemFlashSale = z.infer<typeof itemFlashSaleSchema>;

/** The store's own discount, when it beats any flash sale. Exactly one of the two values is set. */
export const itemStoreDiscountSchema = z.object({
  id: idSchema,
  name: z.string(),
  percentBps: z.number().int().nullable(),
  /** Off each unit. */
  amountCentavos: nonNegativeCentavosSchema.nullable(),
  endsAt: timestampSchema,
});
export type ItemStoreDiscount = z.infer<typeof itemStoreDiscountSchema>;

export const productCardSchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  categoryId: idSchema.nullable(),
  name: z.string(),
  description: z.string().nullable(),
  /** 200px thumb of the first image. */
  imageUrl: urlSchema.nullable(),
  /** Lowest price a customer can pick (cheapest available variant, else base price). */
  fromPriceCentavos: nonNegativeCentavosSchema,
  /** fromPrice during a flash sale or store discount (the lower one). */
  salePriceCentavos: nonNegativeCentavosSchema.nullable(),
  flashSale: itemFlashSaleSchema.nullable(),
  /** Set instead of flashSale when the store discount gives the sale price. */
  storeDiscount: itemStoreDiscountSchema.nullable(),
  compareAtPriceCentavos: nonNegativeCentavosSchema.nullable(),
  dietaryTags: z.array(dietaryTagSchema),
  isFeatured: z.boolean(),
  /** Only wholesale buyers get to see these. */
  isWholesaleOnly: z.boolean(),
  isSoldOut: z.boolean(),
  isLowStock: z.boolean(),
  /** Has variants or modifier groups: open the detail sheet before adding to cart. */
  hasOptions: z.boolean(),
});
export type ProductCard = z.infer<typeof productCardSchema>;

export const publicVariantSchema = z.object({
  id: idSchema,
  name: z.string(),
  priceCentavos: nonNegativeCentavosSchema,
  salePriceCentavos: nonNegativeCentavosSchema.nullable(),
  isAvailable: z.boolean(),
  isSoldOut: z.boolean(),
  isLowStock: z.boolean(),
});
export type PublicVariant = z.infer<typeof publicVariantSchema>;

/** Product detail as customers see it: no SKU, stock counts or internal flags. */
export const publicProductSchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  categoryId: idSchema.nullable(),
  name: z.string(),
  description: z.string().nullable(),
  images: z.array(productImageSchema),
  basePriceCentavos: nonNegativeCentavosSchema,
  /** Base price during a flash sale or store discount (the lower one); add-ons keep their price. */
  salePriceCentavos: nonNegativeCentavosSchema.nullable(),
  flashSale: itemFlashSaleSchema.nullable(),
  /** Set instead of flashSale when the store discount gives the sale price. */
  storeDiscount: itemStoreDiscountSchema.nullable(),
  compareAtPriceCentavos: nonNegativeCentavosSchema.nullable(),
  dietaryTags: z.array(dietaryTagSchema),
  isFeatured: z.boolean(),
  /** Only wholesale buyers get to see these. */
  isWholesaleOnly: z.boolean(),
  isSoldOut: z.boolean(),
  isLowStock: z.boolean(),
  variants: z.array(publicVariantSchema),
  modifierGroups: z.array(modifierGroupSchema),
  /** Wholesale price breaks; empty when the store or product doesn't sell wholesale. */
  wholesaleTiers: z.array(wholesaleTierSchema),
});
export type PublicProduct = z.infer<typeof publicProductSchema>;

export const storeProductsQuerySchema = cursorPageQuerySchema
  .extend(productFiltersSchema.shape)
  .extend({
    /** A parent category includes its subcategories. */
    categoryId: idSchema.optional(),
    featured: z.stringbool().optional(),
    q: searchTextSchema.optional(),
  });
export type StoreProductsQuery = z.input<typeof storeProductsQuerySchema>;

// ------------------------------------------------------------------ search

export const searchProductsQuerySchema = cursorPageQuerySchema
  .extend(nearSchema.shape)
  .extend(productFiltersSchema.shape)
  .extend({ q: searchTextSchema, openNow: z.stringbool().optional() });
export type SearchProductsQuery = z.input<typeof searchProductsQuerySchema>;

export const productHitSchema = z.object({
  product: productCardSchema,
  store: z.object({
    id: idSchema,
    slug: z.string(),
    name: z.string(),
    logoUrl: urlSchema.nullable(),
    isOpen: z.boolean(),
    distanceMeters: z.number().int().nonnegative(),
  }),
});
export type ProductHit = z.infer<typeof productHitSchema>;

export const searchProductsResultSchema = cursorPageSchema(productHitSchema).extend({
  zoneId: idSchema.nullable(),
});
export type SearchProductsResult = z.infer<typeof searchProductsResultSchema>;

export const MAX_SUGGESTIONS = 5;

export const suggestQuerySchema = nearSchema.extend({ q: z.string().trim().min(1).max(60) });
export type SuggestQuery = z.input<typeof suggestQuerySchema>;

/** Autocomplete: a fixed top-N (MAX_SUGGESTIONS each), not a paginated list. */
export const suggestionsSchema = z.object({
  stores: z
    .array(
      z.object({ id: idSchema, slug: z.string(), name: z.string(), logoUrl: urlSchema.nullable() }),
    )
    .max(MAX_SUGGESTIONS),
  /** Distinct product names to search for. */
  products: z.array(z.string()).max(MAX_SUGGESTIONS),
});
export type Suggestions = z.infer<typeof suggestionsSchema>;
