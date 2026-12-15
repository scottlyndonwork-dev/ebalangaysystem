import { z } from 'zod';
import { businessTypeSchema, payoutStatusSchema, settlementStatusSchema } from '../enums.js';
import {
  basisPointsSchema,
  centavosSchema,
  cursorPageQuerySchema,
  dateKeySchema,
  idSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
} from './common.js';

export const payeeTypeSchema = z.enum(['merchant', 'rider']);
export type PayeeType = z.infer<typeof payeeTypeSchema>;

/** Period statement: what the platform owes a merchant or rider. */
export const settlementSchema = z.object({
  id: idSchema,
  payeeType: payeeTypeSchema,
  payeeId: idSchema,
  /** Manila calendar days, inclusive. */
  periodStart: dateKeySchema,
  periodEnd: dateKeySchema,
  orderCount: z.number().int().nonnegative(),
  grossCentavos: nonNegativeCentavosSchema,
  commissionCentavos: nonNegativeCentavosSchema,
  feesCentavos: nonNegativeCentavosSchema,
  /** COD cash the payee already collected and owes back. */
  cashCollectedCentavos: nonNegativeCentavosSchema,
  adjustmentsCentavos: centavosSchema,
  /** May be negative when COD collected exceeds earnings. */
  netPayableCentavos: centavosSchema,
  status: settlementStatusSchema,
  createdAt: timestampSchema,
});
export type Settlement = z.infer<typeof settlementSchema>;

export const payoutMethodSchema = z.enum(['gcash', 'maya', 'bank']);

export const payoutSchema = z.object({
  id: idSchema,
  payeeType: payeeTypeSchema,
  payeeId: idSchema,
  settlementId: idSchema.nullable(),
  amountCentavos: nonNegativeCentavosSchema,
  status: payoutStatusSchema,
  method: payoutMethodSchema,
  /** e.g. "GCash •••• 4567". Full account numbers never leave the server. */
  destinationLabel: z.string(),
  providerReference: z.string().nullable(),
  failureReason: z.string().nullable(),
  requestedAt: timestampSchema,
  paidAt: timestampSchema.nullable(),
});
export type Payout = z.infer<typeof payoutSchema>;

/** Send with an Idempotency-Key header. */
export const requestPayoutInputSchema = z.object({
  amountCentavos: nonNegativeCentavosSchema.refine((v) => v > 0, 'Amount must be positive'),
  payoutAccountId: idSchema,
});
export type RequestPayoutInput = z.infer<typeof requestPayoutInputSchema>;

export const listSettlementsQuerySchema = cursorPageQuerySchema.extend({
  payeeType: payeeTypeSchema.optional(),
  payeeId: idSchema.optional(),
  status: settlementStatusSchema.optional(),
});

const commissionBpsSchema = basisPointsSchema.max(10_000);

/** Commission for one store type. A store's own rate wins over it; the platform default is last. */
export const commissionRuleSchema = z.object({
  businessType: businessTypeSchema,
  commissionBps: commissionBpsSchema,
  updatedAt: timestampSchema,
});
export type CommissionRule = z.infer<typeof commissionRuleSchema>;

/** GET /v1/admin/commission. At most one rule per store type, so not paginated. */
export const commissionOverviewSchema = z.object({
  defaultCommissionBps: commissionBpsSchema,
  posCommissionBps: commissionBpsSchema,
  rules: z.array(commissionRuleSchema),
});
export type CommissionOverview = z.infer<typeof commissionOverviewSchema>;

export const setCommissionRuleInputSchema = z.object({ commissionBps: commissionBpsSchema });
export type SetCommissionRuleInput = z.infer<typeof setCommissionRuleInputSchema>;

/** Null clears the store's own rate. */
export const setMerchantCommissionInputSchema = z.object({
  commissionBps: commissionBpsSchema.nullable(),
});
export type SetMerchantCommissionInput = z.infer<typeof setMerchantCommissionInputSchema>;

/** Time window in which orders earn extra points (20000 = double). The best matching event wins. */
export const pointsEventSchema = z.object({
  id: idSchema,
  title: z.string(),
  multiplierBps: z.number().int(),
  /** Null = every store. */
  merchantId: idSchema.nullable(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  isActive: z.boolean(),
  createdAt: timestampSchema,
});
export type PointsEvent = z.infer<typeof pointsEventSchema>;

export const createPointsEventInputSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    /** Above 1x, at most 5x. */
    multiplierBps: z.number().int().min(10_001).max(50_000),
    merchantId: idSchema.optional(),
    startsAt: timestampSchema,
    endsAt: timestampSchema,
  })
  .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt), {
    message: 'Must end after it starts',
    path: ['endsAt'],
  });
export type CreatePointsEventInput = z.infer<typeof createPointsEventInputSchema>;

/** GET /v1/admin/points/events; cursor = event id (newest first). */
export const pointsEventQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  merchantId: idSchema.optional(),
});
