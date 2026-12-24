import { z } from 'zod';
import { applyBasisPoints, type Centavos, subtractCentavos } from '../money.js';
import { voucherSegmentSchema } from '../enums.js';
import { nearSchema } from './browse.js';
import {
  cursorPageQuerySchema,
  idSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
} from './common.js';
import { voucherSchema } from './payment.js';

// ------------------------------------------------------------------ vouchers

const positiveCentavos = nonNegativeCentavosSchema.refine((v) => v > 0, 'Must be more than zero');
const positiveCount = z.number().int().min(1).max(1_000_000);

/** Longest a voucher or sale may run. */
export const MAX_PROMO_DAYS = 366;
const validWindow = (v: { startsAt: string; endsAt: string }) => {
  const ms = Date.parse(v.endsAt) - Date.parse(v.startsAt);
  return ms > 0 && ms <= MAX_PROMO_DAYS * 86_400_000;
};
const WINDOW_MESSAGE = { path: ['endsAt'], message: 'Must end after it starts, within a year' };

const voucherInputBase = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,32}$/, 'Use 3 to 32 letters and numbers'),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(500).nullable().default(null),
  minSpendCentavos: nonNegativeCentavosSchema.default(0),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  /** Total uses; null = no limit. */
  usageLimit: positiveCount.nullable().default(null),
  perUserLimit: z.number().int().min(1).max(100).default(1),
  segment: voucherSegmentSchema.default('everyone'),
  isPublic: z.boolean().default(false),
});
const fixedPart = { discountType: z.literal('fixed'), amountCentavos: positiveCentavos };
const percentPart = {
  discountType: z.literal('percent'),
  percentBps: z.number().int().min(1).max(10_000),
  maxDiscountCentavos: positiveCentavos.nullable().default(null),
};
const freeDeliveryPart = {
  discountType: z.literal('free_delivery'),
  maxDiscountCentavos: positiveCentavos.nullable().default(null),
};

/** A store's voucher; the store pays for the discount. */
export const createVoucherInputSchema = z
  .discriminatedUnion('discountType', [
    voucherInputBase.extend(fixedPart),
    voucherInputBase.extend(percentPart),
    voucherInputBase.extend(freeDeliveryPart),
  ])
  .refine(validWindow, WINDOW_MESSAGE);
export type CreateVoucherInput = z.input<typeof createVoucherInputSchema>;

/** The platform pays. With a merchantId it only works at that store. */
const adminVoucherBase = voucherInputBase.extend({ merchantId: idSchema.nullable().default(null) });
export const adminCreateVoucherInputSchema = z
  .discriminatedUnion('discountType', [
    adminVoucherBase.extend(fixedPart),
    adminVoucherBase.extend(percentPart),
    adminVoucherBase.extend(freeDeliveryPart),
  ])
  .refine(validWindow, WINDOW_MESSAGE)
  .refine((v) => v.segment !== 'followers' || v.merchantId !== null, {
    path: ['segment'],
    message: 'Followers belong to a store: set merchantId',
  });
export type AdminCreateVoucherInput = z.input<typeof adminCreateVoucherInputSchema>;

/** The discount itself never changes once created: end the voucher and make a new one. */
export const updateVoucherInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(500).nullable(),
    endsAt: timestampSchema,
    usageLimit: positiveCount.nullable(),
    isPublic: z.boolean(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateVoucherInput = z.infer<typeof updateVoucherInputSchema>;

/** Uses so far; a cancelled order gives its use back, so it never counts. */
export const voucherStatsSchema = z.object({
  orders: z.number().int(),
  customers: z.number().int(),
  /** What the store gave away. */
  discountCentavos: nonNegativeCentavosSchema,
  /** Item totals of those orders, before the voucher. */
  salesCentavos: nonNegativeCentavosSchema,
});
export type VoucherStats = z.infer<typeof voucherStatsSchema>;
/** GET /v1/merchants/:id/vouchers: a store's voucher with its uses. */
export const merchantVoucherSchema = z.intersection(
  voucherSchema,
  z.object({ stats: voucherStatsSchema }),
);
export type MerchantVoucher = z.infer<typeof merchantVoucherSchema>;

export const listVouchersQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  isActive: z.stringbool().optional(),
});
export type ListVouchersQuery = z.input<typeof listVouchersQuerySchema>;
export const adminVouchersQuerySchema = listVouchersQuerySchema.extend({
  merchantId: idSchema.optional(),
  code: z.string().trim().toUpperCase().max(32).optional(),
});

/** GET /v1/vouchers: platform-wide vouchers, plus a store's own when merchantId is given. */
export const customerVouchersQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  merchantId: idSchema.optional(),
});
export const customerVoucherSchema = z.object({
  voucher: voucherSchema,
  /** False when this customer can't use it: not in its group, or already used up. */
  eligible: z.boolean(),
  /** Same codes as cart warnings, e.g. VOUCHER_USER_LIMIT. */
  reason: z.string().nullable(),
});
export type CustomerVoucher = z.infer<typeof customerVoucherSchema>;

// ------------------------------------------------------------------ flash sales

export const flashSaleStatusSchema = z.enum(['scheduled', 'live', 'ended', 'cancelled']);
export type FlashSaleStatus = z.infer<typeof flashSaleStatusSchema>;

export const flashSaleSchema = z.object({
  id: idSchema,
  /** Null = a platform sale that stores join. */
  merchantId: idSchema.nullable(),
  name: z.string(),
  description: z.string().nullable(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  /** Platform sales: stores join or change their items until then. */
  joinBy: timestampSchema.nullable(),
  minDiscountBps: z.number().int(),
  status: flashSaleStatusSchema,
});
export type FlashSale = z.infer<typeof flashSaleSchema>;

/** Sales of items with a lower price; orders that are not cancelled. */
export const priceCutStatsSchema = z.object({
  orders: z.number().int(),
  units: z.number().int(),
  /** What customers saved: (normal price - price paid) x units. */
  savedCentavos: nonNegativeCentavosSchema,
});
export type PriceCutStats = z.infer<typeof priceCutStatsSchema>;

const saleDiscountSchema = z.number().int().min(100).max(9_000);
/** What a store puts in a sale: one discount for all its items. The store pays for it. */
export const flashSaleItemsInputSchema = z.object({
  productIds: z
    .array(idSchema)
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate item'),
  discountBps: saleDiscountSchema,
});
export type FlashSaleItemsInput = z.infer<typeof flashSaleItemsInputSchema>;

export const merchantFlashSaleSchema = flashSaleSchema.extend({
  /** Null = the store hasn't joined. */
  items: z
    .object({
      productIds: z.array(idSchema),
      discountBps: z.number().int(),
      /** Those of productIds still in the catalog, with their names. */
      products: z.array(z.object({ id: idSchema, name: z.string() })),
    })
    .nullable(),
  /** This store's sales in it. */
  stats: priceCutStatsSchema,
});
export type MerchantFlashSale = z.infer<typeof merchantFlashSaleSchema>;

const saleInputBase = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().max(500).nullable().default(null),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
});
export const createStoreFlashSaleInputSchema = saleInputBase
  .extend(flashSaleItemsInputSchema.shape)
  .refine(validWindow, WINDOW_MESSAGE);
export type CreateStoreFlashSaleInput = z.input<typeof createStoreFlashSaleInputSchema>;

export const createFlashSaleInputSchema = saleInputBase
  .extend({
    /** Defaults to the start. */
    joinBy: timestampSchema.nullable().default(null),
    minDiscountBps: saleDiscountSchema.default(1_000),
  })
  .refine(validWindow, WINDOW_MESSAGE)
  .refine((v) => !v.joinBy || Date.parse(v.joinBy) <= Date.parse(v.startsAt), {
    path: ['joinBy'],
    message: 'Must be before the sale starts',
  });
export type CreateFlashSaleInput = z.input<typeof createFlashSaleInputSchema>;

export const merchantFlashSalesQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: flashSaleStatusSchema.optional(),
  scope: z.enum(['own', 'platform']).optional(),
});
export type MerchantFlashSalesQuery = z.input<typeof merchantFlashSalesQuerySchema>;
/** Without merchantId: platform sales only. */
export const adminFlashSalesQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: flashSaleStatusSchema.optional(),
  merchantId: idSchema.optional(),
});
export const publicFlashSalesQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: flashSaleStatusSchema.extract(['scheduled', 'live']).default('live'),
});
export const flashSaleProductsQuerySchema = cursorPageQuerySchema.extend(nearSchema.shape);

export const flashSaleStoreSchema = z.object({
  merchantId: idSchema,
  name: z.string(),
  productIds: z.array(idSchema),
  discountBps: z.number().int(),
  joinedAt: timestampSchema,
});
export type FlashSaleStore = z.infer<typeof flashSaleStoreSchema>;

// ------------------------------------------------------------------ store discounts

export const discountStatusSchema = flashSaleStatusSchema;
export type DiscountStatus = FlashSaleStatus;
/** store = every item; products = the chosen ones. */
export const discountScopeSchema = z.enum(['store', 'products']);
export type DiscountScope = z.infer<typeof discountScopeSchema>;

/** No price cut takes more than this off an item, so nothing ends up free. */
export const MAX_DISCOUNT_BPS = 9_000;
export const MAX_DISCOUNT_PRODUCTS = 200;

/**
 * Unit price after a store discount. Add-ons keep their price; a fixed amount never takes more
 * than MAX_DISCOUNT_BPS off.
 */
export function storeDiscountPrice(
  price: Centavos,
  d: { percentBps: number | null; amountCentavos: Centavos | null },
): Centavos {
  const cap = applyBasisPoints(price, MAX_DISCOUNT_BPS);
  const off =
    d.percentBps !== null ? applyBasisPoints(price, d.percentBps) : (d.amountCentavos ?? 0);
  return Math.max(0, subtractCentavos(price, Math.min(off, cap)));
}

export const discountSchema = z.object({
  id: idSchema,
  merchantId: idSchema,
  name: z.string(),
  scope: discountScopeSchema,
  /** Empty for scope = store. */
  productIds: z.array(idSchema),
  /** Those of productIds still in the catalog, with their names. */
  products: z.array(z.object({ id: idSchema, name: z.string() })),
  /** Exactly one of these is set. */
  percentBps: z.number().int().nullable(),
  amountCentavos: nonNegativeCentavosSchema.nullable(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  status: discountStatusSchema,
  createdAt: timestampSchema,
  stats: priceCutStatsSchema,
});
export type Discount = z.infer<typeof discountSchema>;

const discountFields = z.object({
  name: z.string().trim().min(3).max(80),
  scope: discountScopeSchema,
  productIds: z
    .array(idSchema)
    .max(MAX_DISCOUNT_PRODUCTS)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate item'),
  percentBps: z.number().int().min(100).max(MAX_DISCOUNT_BPS).nullable(),
  amountCentavos: positiveCentavos.nullable(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
});
export type DiscountFields = z.infer<typeof discountFields>;

/** Rules on a whole discount; the API runs them again on an edit merged with what is stored. */
export function discountIssues(v: DiscountFields): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if ((v.percentBps === null) === (v.amountCentavos === null)) {
    out.push({ path: 'percentBps', message: 'Give a percentage or an amount' });
  }
  if (v.scope === 'products' && v.productIds.length === 0) {
    out.push({ path: 'productIds', message: 'Pick at least one item' });
  }
  if (v.scope === 'store' && v.productIds.length > 0) {
    out.push({ path: 'productIds', message: 'A store-wide discount has no item list' });
  }
  if (!validWindow(v)) out.push({ path: 'endsAt', message: WINDOW_MESSAGE.message });
  return out;
}

export const createDiscountInputSchema = discountFields
  .extend({
    productIds: discountFields.shape.productIds.default([]),
    percentBps: discountFields.shape.percentBps.default(null),
    amountCentavos: discountFields.shape.amountCentavos.default(null),
  })
  .superRefine((v, ctx) => {
    for (const i of discountIssues(v)) ctx.addIssue({ code: 'custom', ...i, path: [i.path] });
  });
export type CreateDiscountInput = z.input<typeof createDiscountInputSchema>;

/** Before it starts anything can change; once live only the name and the end. */
export const updateDiscountInputSchema = discountFields
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateDiscountInput = z.infer<typeof updateDiscountInputSchema>;

export const merchantDiscountsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: discountStatusSchema.optional(),
});
export type MerchantDiscountsQuery = z.input<typeof merchantDiscountsQuerySchema>;
