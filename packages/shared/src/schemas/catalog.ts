import { z } from 'zod';
import {
  centavosSchema,
  cursorPageQuerySchema,
  cursorPageSchema,
  dateKeySchema,
  idSchema,
  localeSchema,
  nonNegativeCentavosSchema,
  partialUpdate,
  timeOfDaySchema,
  timestampSchema,
  urlSchema,
} from './common.js';

// ------------------------------------------------------------------ categories

export const productCategorySchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  /** Null for a top-level category. */
  parentId: idSchema.nullable(),
  name: z.string().min(1).max(80),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
  /** Directly in this category, archived ones left out. */
  productCount: z.number().int().nonnegative(),
});
export type ProductCategory = z.infer<typeof productCategorySchema>;

export const createCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().default(true),
  /** Makes this a subcategory. One level only. */
  parentId: idSchema.nullable().default(null),
});
export type CreateCategoryInput = z.input<typeof createCategoryInputSchema>;

export const updateCategoryInputSchema = partialUpdate(createCategoryInputSchema).refine(
  (v) => Object.keys(v).length > 0,
  'Nothing to update',
);
export type UpdateCategoryInput = z.input<typeof updateCategoryInputSchema>;

/** Full new order: every id listed gets sortOrder = its index. */
export const reorderInputSchema = z.object({
  ids: z
    .array(idSchema)
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate ids'),
});
export type ReorderInput = z.infer<typeof reorderInputSchema>;

// ------------------------------------------------------------------ inventory

export const DietaryTag = {
  VEGETARIAN: 'vegetarian',
  VEGAN: 'vegan',
  HALAL: 'halal',
  NO_PORK: 'no_pork',
  GLUTEN_FREE: 'gluten_free',
  DAIRY_FREE: 'dairy_free',
  NUT_FREE: 'nut_free',
  SPICY: 'spicy',
} as const;
export const dietaryTagSchema = z.enum([
  'vegetarian',
  'vegan',
  'halal',
  'no_pork',
  'gluten_free',
  'dairy_free',
  'nut_free',
  'spicy',
]);
export type DietaryTag = z.infer<typeof dietaryTagSchema>;

/** Stock of one product (no variants) or one variant. Null when inventory isn't tracked. */
export const stockLevelSchema = z.object({
  quantity: z.number().int().nonnegative(),
  lowStockThreshold: z.number().int().nonnegative(),
  isLow: z.boolean(),
  isSoldOut: z.boolean(),
});
export type StockLevel = z.infer<typeof stockLevelSchema>;

export const StockMovementReason = {
  SALE: 'sale',
  /** Sold at the counter, outside the app. */
  WALK_IN: 'walk_in',
  RESTOCK: 'restock',
  ADJUSTMENT: 'adjustment',
  WASTE: 'waste',
  RETURN: 'return',
  CANCEL: 'cancel',
} as const;
/** Reasons a merchant may record by hand (sale/cancel come from orders). */
export const manualStockReasonSchema = z.enum([
  'walk_in',
  'restock',
  'adjustment',
  'waste',
  'return',
]);
export const stockMovementReasonSchema = z.enum([
  'sale',
  'walk_in',
  'restock',
  'adjustment',
  'waste',
  'return',
  'cancel',
]);

export const updateStockInputSchema = z
  .object({
    /** Required when the product has variants (stock is per variant); null otherwise. */
    variantId: idSchema.nullable().default(null),
    /** Absolute quantity for "set", signed delta for "adjust". */
    mode: z.enum(['set', 'adjust']),
    quantity: z.number().int().min(-1_000_000).max(1_000_000),
    reason: manualStockReasonSchema,
    note: z.string().trim().max(200).optional(),
    lowStockThreshold: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((v) => v.mode === 'adjust' || v.quantity >= 0, {
    path: ['quantity'],
    message: 'Quantity must be >= 0',
  })
  .refine((v) => v.reason !== 'walk_in' || (v.mode === 'adjust' && v.quantity < 0), {
    path: ['quantity'],
    message: 'A walk-in sale takes items out: use adjust with a negative quantity',
  })
  // 0 with a threshold changes only the threshold, whatever the count is by now.
  .refine((v) => v.mode === 'set' || v.quantity !== 0 || v.lowStockThreshold !== undefined, {
    path: ['quantity'],
    message: 'Adjustment cannot be 0',
  });
export type UpdateStockInput = z.input<typeof updateStockInputSchema>;

export const inventoryItemSchema = z.object({
  productId: idSchema,
  productName: z.string(),
  variantId: idSchema.nullable(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  isKey: z.boolean(),
  stock: stockLevelSchema,
  /**
   * Likely sales tomorrow: the average of the last 4 weeks on that weekday, rounded up. It covers
   * the whole product, so every variant of it carries the same number. Null = not enough sales.
   */
  forecastTomorrow: z
    .object({ quantity: z.number().int().positive(), weeks: z.number().int().min(1).max(4) })
    .nullable(),
  updatedAt: timestampSchema,
});
export type InventoryItem = z.infer<typeof inventoryItemSchema>;

export const listInventoryQuerySchema = cursorPageQuerySchema.extend({
  /** Only items at or below their low-stock threshold (sold out included). */
  low: z.stringbool().optional(),
  /** Part of the product's name or SKU. */
  q: z.string().trim().min(1).max(80).optional(),
});
export type ListInventoryQuery = z.input<typeof listInventoryQuerySchema>;

export const stockMovementSchema = z.object({
  id: idSchema,
  productId: idSchema,
  productName: z.string(),
  variantId: idSchema.nullable(),
  variantName: z.string().nullable(),
  delta: z.number().int(),
  reason: stockMovementReasonSchema,
  orderId: idSchema.nullable(),
  orderCode: z.string().nullable(),
  actorUserId: idSchema.nullable(),
  /** Staff member's name in this store; null for customers and the system. */
  actorName: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: timestampSchema,
});
export type StockMovement = z.infer<typeof stockMovementSchema>;

export const listStockMovementsQuerySchema = cursorPageQuerySchema.extend({
  productId: idSchema.optional(),
});
export type ListStockMovementsQuery = z.input<typeof listStockMovementsQuerySchema>;

/** Units moved on one day. closing = opening + net of everything below. */
const movementTotals = {
  sold: z.number().int(),
  /** Put back by cancelled orders, of this or an earlier day. */
  cancelled: z.number().int(),
  walkIn: z.number().int(),
  wasted: z.number().int(),
  restocked: z.number().int(),
  returned: z.number().int(),
  /** Signed: corrections up or down. */
  adjusted: z.number().int(),
};

export const inventoryReportQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  /** Manila calendar day; today when left out. */
  date: dateKeySchema.optional(),
});
export type InventoryReportQuery = z.input<typeof inventoryReportQuerySchema>;

export const inventoryReportItemSchema = z.object({
  productId: idSchema,
  productName: z.string(),
  variantId: idSchema.nullable(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  /** Null when this stock is no longer counted (e.g. the product got variants since). */
  opening: z.number().int().nullable(),
  /** End of the day, or now for today. */
  closing: z.number().int().nullable(),
  ...movementTotals,
});
export type InventoryReportItem = z.infer<typeof inventoryReportItemSchema>;

/** Only items that moved that day. `totals` covers the whole day, not just this page. */
export const inventoryReportSchema = cursorPageSchema(inventoryReportItemSchema).extend({
  date: dateKeySchema,
  totals: z.object(movementTotals),
});
export type InventoryReport = z.infer<typeof inventoryReportSchema>;

// ------------------------------------------------------------------ products

export const productImageSchema = z.object({
  id: idSchema,
  /** Full-size WebP (max 2048px). */
  url: urlSchema,
  /** 200px WebP. */
  thumbUrl: urlSchema,
  /** 800px WebP. */
  displayUrl: urlSchema,
  sortOrder: z.number().int(),
});
export type ProductImage = z.infer<typeof productImageSchema>;
export const MAX_PRODUCT_IMAGES = 10;
export const MAX_PRODUCT_DESCRIPTION = 2000;

export const variantSchema = z.object({
  id: idSchema,
  productId: idSchema,
  name: z.string().min(1).max(80),
  priceCentavos: nonNegativeCentavosSchema,
  sku: z.string().max(64).nullable(),
  isAvailable: z.boolean(),
  sortOrder: z.number().int(),
  stock: stockLevelSchema.nullable(),
});
export type Variant = z.infer<typeof variantSchema>;

export const modifierOptionSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(80),
  /** May be negative, e.g. "no rice". */
  priceDeltaCentavos: centavosSchema,
  isAvailable: z.boolean(),
});
export type ModifierOption = z.infer<typeof modifierOptionSchema>;

const selectBounds = (g: { minSelect: number; maxSelect: number }) => g.minSelect <= g.maxSelect;

export const modifierGroupSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1).max(80),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(20),
    options: z.array(modifierOptionSchema).min(1).max(50),
  })
  .refine(selectBounds, 'minSelect must be <= maxSelect');
export type ModifierGroup = z.infer<typeof modifierGroupSchema>;

/** Wholesale price breaks; only for stores with wholesale (see hasWholesale). */
export const wholesaleTierSchema = z.object({
  /** Null = applies to the product (or every variant without its own tiers). */
  variantId: idSchema.nullable(),
  minQuantity: z.number().int().min(2).max(1_000_000),
  unitPriceCentavos: nonNegativeCentavosSchema,
});
export type WholesaleTier = z.infer<typeof wholesaleTierSchema>;

export const productSchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  categoryId: idSchema.nullable(),
  name: z.string().min(1).max(120),
  description: z.string().max(MAX_PRODUCT_DESCRIPTION).nullable(),
  images: z.array(productImageSchema).max(MAX_PRODUCT_IMAGES),
  basePriceCentavos: nonNegativeCentavosSchema,
  compareAtPriceCentavos: nonNegativeCentavosSchema.nullable(),
  sku: z.string().max(64).nullable(),
  isAvailable: z.boolean(),
  /** The store auto-pauses while a key product is sold out. */
  isKey: z.boolean(),
  isFeatured: z.boolean(),
  /** Wholesale tiers apply only while this is on. */
  wholesaleEnabled: z.boolean(),
  /** Only wholesale buyers can see and order it. */
  isWholesaleOnly: z.boolean(),
  /** Put away: hidden from customers until restored. */
  isArchived: z.boolean(),
  dietaryTags: z.array(dietaryTagSchema),
  trackInventory: z.boolean(),
  /** Product-level stock; null when untracked or when stock is kept per variant. */
  stock: stockLevelSchema.nullable(),
  /** Tracked and nothing left to sell (all variants sold out, if any). */
  isSoldOut: z.boolean(),
  variants: z.array(variantSchema),
  modifierGroups: z.array(modifierGroupSchema),
  wholesaleTiers: z.array(wholesaleTierSchema),
  sortOrder: z.number().int(),
  version: z.number().int().nonnegative(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Product = z.infer<typeof productSchema>;

const modifierGroupInputSchema = z
  .object({
    id: idSchema.optional(),
    name: z.string().trim().min(1).max(80),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(20),
    options: z
      .array(
        z.object({
          id: idSchema.optional(),
          name: z.string().trim().min(1).max(80),
          priceDeltaCentavos: centavosSchema.refine((v) => Math.abs(v) <= 100_000_00, 'Too large'),
          isAvailable: z.boolean().default(true),
        }),
      )
      .min(1)
      .max(50),
  })
  .refine(selectBounds, 'minSelect must be <= maxSelect');

const variantInputSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(80),
  priceCentavos: nonNegativeCentavosSchema,
  sku: z.string().trim().max(64).nullable().default(null),
  isAvailable: z.boolean().default(true),
  /** Opening stock; only while trackInventory is on and this variant was not counted before. */
  initialStock: z.number().int().nonnegative().max(1_000_000).optional(),
});

/** Tiers reference variants by position in `variants` because new variants have no id yet. */
const wholesaleTierInputSchema = z.object({
  variantIndex: z.number().int().nonnegative().nullable().default(null),
  minQuantity: z.number().int().min(2).max(1_000_000),
  unitPriceCentavos: nonNegativeCentavosSchema,
});

const productFieldsSchema = z.object({
  categoryId: idSchema.nullable().default(null),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(MAX_PRODUCT_DESCRIPTION).nullable().default(null),
  basePriceCentavos: nonNegativeCentavosSchema,
  compareAtPriceCentavos: nonNegativeCentavosSchema.nullable().default(null),
  sku: z.string().trim().max(64).nullable().default(null),
  isAvailable: z.boolean().default(true),
  isKey: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  /** Left out: turned on when wholesale tiers are sent. */
  wholesaleEnabled: z.boolean().optional(),
  isWholesaleOnly: z.boolean().default(false),
  dietaryTags: z
    .array(dietaryTagSchema)
    .max(dietaryTagSchema.options.length)
    .transform((t) => [...new Set(t)])
    .default([]),
  trackInventory: z.boolean().default(false),
  variants: z.array(variantInputSchema).max(50).default([]),
  modifierGroups: z.array(modifierGroupInputSchema).max(20).default([]),
  wholesaleTiers: z.array(wholesaleTierInputSchema).max(20).default([]),
});

export const createProductInputSchema = productFieldsSchema.extend({
  /** Opening stock for a product without variants; only when trackInventory is on. */
  initialStock: z.number().int().nonnegative().max(1_000_000).optional(),
});
export type CreateProductInput = z.input<typeof createProductInputSchema>;

/**
 * Partial update. `variants`, `modifierGroups` and `wholesaleTiers`, when sent, replace the
 * whole list: items with an `id` are updated, items without are created, missing ones removed.
 * Stock that is already counted changes through the inventory endpoint, never here.
 */
export const updateProductInputSchema = partialUpdate(productFieldsSchema)
  .extend({
    variants: z.array(variantInputSchema).max(50).optional(),
    /** Opening stock when a product without variants starts being counted. */
    initialStock: z.number().int().nonnegative().max(1_000_000).optional(),
    /** Optimistic concurrency: must match the current product version. */
    version: z.number().int().nonnegative(),
  })
  .strict();
export type UpdateProductInput = z.input<typeof updateProductInputSchema>;

export const listProductsQuerySchema = cursorPageQuerySchema.extend({
  categoryId: idSchema.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  available: z.stringbool().optional(),
  /** Only key products (true) or only the others (false). */
  key: z.stringbool().optional(),
  featured: z.stringbool().optional(),
  wholesale: z.stringbool().optional(),
  /** Left out: everything except archived products. */
  status: z.enum(['active', 'inactive', 'archived']).optional(),
  /** low = at or below the threshold but not sold out; untracked products are never low or out. */
  stock: z.enum(['in', 'low', 'out']).optional(),
  sort: z.enum(['menu', 'name', 'name_desc', 'price_asc', 'price_desc', 'newest']).default('menu'),
});
export type ListProductsQuery = z.input<typeof listProductsQuerySchema>;

export const MAX_BULK_PRODUCTS = 200;
const bulkIds = z
  .array(idSchema)
  .min(1)
  .max(MAX_BULK_PRODUCTS)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate ids');
/**
 * One change to many products, all or nothing. Archived products come back inactive, so nothing
 * goes on sale by surprise. Deleted products stay on past orders.
 */
export const bulkProductsInputSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.enum(['activate', 'deactivate', 'archive', 'restore', 'delete']),
    ids: bulkIds,
  }),
  z.object({ action: z.literal('move'), ids: bulkIds, categoryId: idSchema.nullable() }),
]);
export type BulkProductsInput = z.infer<typeof bulkProductsInputSchema>;
export const bulkProductsResultSchema = z.object({ updated: z.number().int().nonnegative() });
export type BulkProductsResult = z.infer<typeof bulkProductsResultSchema>;

export const reorderImagesInputSchema = reorderInputSchema;

// ------------------------------------------------------------------ AI help

/** AI features this server offers; buttons for the others stay hidden. */
export const aiFeaturesSchema = z.object({ productDescription: z.boolean() });
export type AiFeatures = z.infer<typeof aiFeaturesSchema>;

/** Per store, counted from midnight in Manila. */
export const MAX_DESCRIPTIONS_PER_DAY = 50;
export const describeProductInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /** What the store wants mentioned. */
  notes: z.string().trim().max(500).default(''),
  locale: localeSchema,
  /** A saved product, whose first photo is looked at too. */
  productId: idSchema.nullable().default(null),
});
export type DescribeProductInput = z.input<typeof describeProductInputSchema>;
export const productDescriptionSchema = z.object({
  description: z.string().max(MAX_PRODUCT_DESCRIPTION),
});
export type ProductDescription = z.infer<typeof productDescriptionSchema>;

// ------------------------------------------------------------------ menu schedules

/** Time-boxed menu, e.g. breakfast 06:00-10:30. Empty id lists = the whole menu. */
export const menuScheduleSchema = z.object({
  id: idSchema,
  name: z.string(),
  /** 0 = Sunday … 6 = Saturday, Asia/Manila. */
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: timeOfDaySchema,
  /** May be earlier than startTime: the window runs past midnight. */
  endTime: timeOfDaySchema,
  productIds: z.array(idSchema),
  categoryIds: z.array(idSchema),
  /** Names for productIds, without products deleted since. */
  products: z.array(z.object({ id: idSchema, name: z.string() })),
  isActive: z.boolean(),
});
export type MenuSchedule = z.infer<typeof menuScheduleSchema>;

const dayOfWeekSchema = z.number().int().min(0).max(6);
const menuWindowFields = {
  name: z.string().trim().min(1).max(80),
  startTime: timeOfDaySchema,
  endTime: timeOfDaySchema,
  productIds: z.array(idSchema).max(500).default([]),
  categoryIds: z.array(idSchema).max(100).default([]),
  isActive: z.boolean().default(true),
};
const timesDiffer = (v: { startTime: string; endTime: string }) => v.startTime !== v.endTime;
const sameTimes = { path: ['endTime'], message: 'End time must differ from start time' };

export const createMenuScheduleInputSchema = z
  .object({ ...menuWindowFields, dayOfWeek: dayOfWeekSchema })
  .refine(timesDiffer, sameTimes);
export type CreateMenuScheduleInput = z.input<typeof createMenuScheduleInputSchema>;

/**
 * One window on several days, saved in one go. `replaces` are the schedules it takes the place
 * of: none for a new window. `window: null` only removes them.
 */
export const saveMenuWindowInputSchema = z
  .object({
    replaces: z.array(idSchema).max(100).default([]),
    window: z
      .object({
        ...menuWindowFields,
        days: z
          .array(dayOfWeekSchema)
          .min(1)
          .max(7)
          .refine((d) => new Set(d).size === d.length, { message: 'Days must be unique' }),
      })
      .refine(timesDiffer, sameTimes)
      .nullable(),
  })
  .refine((v) => v.window !== null || v.replaces.length > 0, {
    path: ['replaces'],
    message: 'Nothing to save or remove',
  });
export type SaveMenuWindowInput = z.input<typeof saveMenuWindowInputSchema>;
export const menuWindowResultSchema = z.object({ items: z.array(menuScheduleSchema) });

/** What a customer sees at a day and time of the week, for the store's own staff. */
export const menuPreviewQuerySchema = cursorPageQuerySchema.extend({
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  time: timeOfDaySchema,
  cursor: idSchema.optional(),
});
export type MenuPreviewQuery = z.infer<typeof menuPreviewQuerySchema>;
export const menuPreviewSchema = z.object({
  /** By the weekly opening hours; holidays and pauses don't count. */
  isStoreOpen: z.boolean(),
  items: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      categoryId: idSchema.nullable(),
      basePriceCentavos: centavosSchema,
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type MenuPreview = z.infer<typeof menuPreviewSchema>;

// ------------------------------------------------------------------ CSV import

/**
 * Columns (header row required, case-insensitive): name, price, sku, category, description,
 * compare_at_price, available, is_key, featured, dietary_tags ("vegan|halal"), track_inventory,
 * stock. A subcategory is written "Meals > Rice meals".
 * Rows with a SKU matching an existing product update it; other rows create products.
 */
export const CATALOG_IMPORT_COLUMNS = [
  'name',
  'price',
  'sku',
  'category',
  'description',
  'compare_at_price',
  'available',
  'is_key',
  'featured',
  'dietary_tags',
  'track_inventory',
  'stock',
] as const;
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** What is wrong, for apps to say in the owner's language. `message` is the English text. */
export const importErrorCodeSchema = z.enum([
  'unreadable',
  'unknown_columns',
  'no_rows',
  'too_many_rows',
  'too_many_cells',
  'too_long',
  'not_money',
  'not_boolean',
  'bad_category',
  'unknown_tags',
  'not_whole_number',
  'required',
  'duplicate_sku',
  'sku_ambiguous',
  'archived',
  'stock_not_tracked',
  'stock_has_variants',
]);
export type ImportErrorCode = z.infer<typeof importErrorCodeSchema>;

export const importRowErrorSchema = z.object({
  /** 1-based line number in the file (the header is line 1). */
  line: z.number().int().positive(),
  column: z.string().nullable(),
  code: importErrorCodeSchema,
  /** Values for the sentence: `max`, `tags`, `columns`, `line`. */
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  message: z.string(),
});
export type ImportRowError = z.infer<typeof importRowErrorSchema>;

export const catalogImportQuerySchema = z.object({
  /** Validate only; report what would happen without writing. */
  dryRun: z.stringbool().default(false),
  /** Import the good rows and leave out the ones with errors. */
  skipInvalid: z.stringbool().default(false),
});

export const catalogImportReportSchema = z.object({
  /** False when nothing was written: a dry run, or errors without skipInvalid. */
  applied: z.boolean(),
  rowCount: z.number().int().nonnegative(),
  /** Rows with errors. The counts below are for the other rows. */
  invalidRows: z.number().int().nonnegative(),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  categoriesCreated: z.number().int().nonnegative(),
  errors: z.array(importRowErrorSchema),
});
export type CatalogImportReport = z.infer<typeof catalogImportReportSchema>;
