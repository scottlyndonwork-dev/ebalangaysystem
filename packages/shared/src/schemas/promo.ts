import { z } from 'zod';
import { voucherSegmentSchema } from '../enums.js';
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

export const listVouchersQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  isActive: z.stringbool().optional(),
});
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
