import { z } from 'zod';
import { businessTypeSchema, payoutStatusSchema, settlementStatusSchema } from '../enums.js';
import {
  basisPointsSchema,
  centavosSchema,
  cursorPageQuerySchema,
  dateKeySchema,
  idSchema,
  nonNegativeCentavosSchema,
  phPhoneSchema,
  timestampSchema,
} from './common.js';
import { otpCodeSchema } from './auth.js';
import { walletSchema, walletTransactionSchema } from './payment.js';

export const payeeTypeSchema = z.enum(['merchant', 'rider']);
export type PayeeType = z.infer<typeof payeeTypeSchema>;

export const payoutMethodSchema = z.enum(['gcash', 'maya', 'bank']);
export type PayoutMethod = z.infer<typeof payoutMethodSchema>;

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
  /** Sent no earlier than this (bank transfers: next business day); null = as soon as possible. */
  scheduledFor: timestampSchema.nullable(),
  /** Held for a manual check before it is sent. */
  underReview: z.boolean(),
  requestedAt: timestampSchema,
  paidAt: timestampSchema.nullable(),
});
export type Payout = z.infer<typeof payoutSchema>;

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
  /** Negative when refunds returned more commission than new sales paid. */
  commissionCentavos: centavosSchema,
  feesCentavos: nonNegativeCentavosSchema,
  /** COD cash the payee already collected and owes back. */
  cashCollectedCentavos: nonNegativeCentavosSchema,
  adjustmentsCentavos: centavosSchema,
  /** May be negative when COD collected exceeds earnings. */
  netPayableCentavos: centavosSchema,
  /** closed = statement final, payout on its way; paid = the money arrived. */
  status: settlementStatusSchema,
  /** Latest payout; a failed one is replaced by a new one. */
  payout: payoutSchema.nullable(),
  paidAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type Settlement = z.infer<typeof settlementSchema>;

/**
 * A store's settlement with its adjustments split out. Both parts are already inside
 * `adjustmentsCentavos`; what is left there is other corrections.
 */
export const merchantSettlementSchema = settlementSchema.extend({
  /** Money returned to customers (zero or negative). */
  refundsCentavos: centavosSchema,
  /** Paid by the platform for cancelled orders the store had started. */
  cancellationProtectionCentavos: nonNegativeCentavosSchema,
});
export type MerchantSettlement = z.infer<typeof merchantSettlementSchema>;

/** Send with an Idempotency-Key header. */
export const requestPayoutInputSchema = z.object({
  amountCentavos: nonNegativeCentavosSchema.refine((v) => v > 0, 'Amount must be positive'),
  payoutAccountId: idSchema,
});
export type RequestPayoutInput = z.infer<typeof requestPayoutInputSchema>;

/** GET /v1/admin/settlements; cursor = settlement id (newest first). */
export const listSettlementsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  payeeType: payeeTypeSchema.optional(),
  payeeId: idSchema.optional(),
  status: settlementStatusSchema.optional(),
});

/** GET /v1/merchants/:merchantId/settlements; cursor = settlement id (newest first). */
export const merchantSettlementQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: settlementStatusSchema.optional(),
});

export const settlementItemTypeSchema = z.enum([
  'order',
  'refund',
  'adjustment',
  'cod',
  'commission',
  'fee',
]);
export type SettlementItemType = z.infer<typeof settlementItemTypeSchema>;

/** One ledger entry paid out by a settlement. */
export const settlementItemSchema = z.object({
  id: idSchema,
  orderId: idSchema.nullable(),
  orderCode: z.string().nullable(),
  type: settlementItemTypeSchema,
  amountCentavos: centavosSchema,
  description: z.string(),
});
export type SettlementItem = z.infer<typeof settlementItemSchema>;

export const settlementItemQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
});

/** Signed link to the statement PDF; open it right away. */
export const settlementStatementSchema = z.object({
  url: z.string(),
  expiresAt: timestampSchema,
});
export type SettlementStatement = z.infer<typeof settlementStatementSchema>;

/** Why the next settlement waits. */
export const settlementBlockSchema = z.enum([
  'below_minimum',
  'no_payout_account',
  'account_cooling',
  'store_suspended',
]);
export type SettlementBlock = z.infer<typeof settlementBlockSchema>;

/** GET /v1/merchants/:merchantId/balance */
export const merchantBalanceSchema = z.object({
  /** Everything the platform holds for the store; negative when the store owes. */
  balanceCentavos: centavosSchema,
  /** The part the next settlement will pay. */
  unsettledCentavos: centavosSchema,
  currency: z.literal('PHP'),
  minSettlementCentavos: nonNegativeCentavosSchema,
  /** Hours between settlements for this store (shorter with a high Trust Score). */
  intervalHours: z.number().int().positive(),
  /** Earliest next settlement; null when blocked, unless a new payout account only has to wait. */
  nextSettlementAt: timestampSchema.nullable(),
  blockedBy: settlementBlockSchema.nullable(),
});
export type MerchantBalance = z.infer<typeof merchantBalanceSchema>;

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

// ---------- Payout accounts ----------

/** Where a rider or merchant is paid. The full number never leaves the server, except to ops. */
export const payoutAccountSchema = z.object({
  id: idSchema,
  method: payoutMethodSchema,
  bankCode: z.string().nullable(),
  accountName: z.string(),
  accountLast4: z.string(),
  isDefault: z.boolean(),
  /** Cashouts to this account are refused before this. */
  usableFrom: timestampSchema,
  createdAt: timestampSchema,
});
export type PayoutAccount = z.infer<typeof payoutAccountSchema>;

/** At most a handful per payee, so not paginated. */
export const payoutAccountsSchema = z.object({ items: z.array(payoutAccountSchema) });

const accountNameSchema = z.string().trim().min(2).max(100);

export const createPayoutAccountInputSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.enum(['gcash', 'maya']),
    accountName: accountNameSchema,
    accountNumber: phPhoneSchema,
  }),
  z.object({
    method: z.literal('bank'),
    /** Short bank code, e.g. BDO, BPI, LANDBANK. */
    bankCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,20}$/),
    accountName: accountNameSchema,
    /** Spaces and dashes are dropped. */
    accountNumber: z
      .string()
      .max(40)
      .transform((v) => v.replace(/[\s-]/g, ''))
      .pipe(z.string().regex(/^\d{8,20}$/, 'Use 8 to 20 digits')),
  }),
]);
export type CreatePayoutAccountInput = z.input<typeof createPayoutAccountInputSchema>;

/**
 * A store owner changing where money goes confirms with a fresh authenticator code once the store
 * is approved. Without it the API answers FORBIDDEN with `details.reason` from
 * PAYOUT_STEP_UP_REASONS; a wrong code is OTP_INVALID.
 */
export const payoutAccountChangeInputSchema = z.object({ totpCode: otpCodeSchema.optional() });
export type PayoutAccountChangeInput = z.infer<typeof payoutAccountChangeInputSchema>;
export const createMerchantPayoutAccountInputSchema = z.intersection(
  createPayoutAccountInputSchema,
  payoutAccountChangeInputSchema,
);
export type CreateMerchantPayoutAccountInput = z.input<
  typeof createMerchantPayoutAccountInputSchema
>;
/** two_factor_required: turn on two-step sign-in first; two_factor_code_required: send totpCode. */
export const PAYOUT_STEP_UP_REASONS = ['two_factor_required', 'two_factor_code_required'] as const;
export type PayoutStepUpReason = (typeof PAYOUT_STEP_UP_REASONS)[number];

/** GET /v1/merchants/:merchantId/ad-spend: Manila days, both included (default last 30). */
export const adSpendQuerySchema = z
  .object({ from: dateKeySchema.optional(), to: dateKeySchema.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    message: 'Must be on or after the start',
  });
export type AdSpendQuery = z.input<typeof adSpendQuerySchema>;

/** Paid ad taps charged to the store's balance. */
export const adSpendSchema = z.object({
  from: dateKeySchema,
  to: dateKeySchema,
  totalCentavos: nonNegativeCentavosSchema,
  taps: z.number().int().nonnegative(),
  /** Campaigns with any charge in the range, biggest spend first. */
  campaigns: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      taps: z.number().int().nonnegative(),
      spentCentavos: nonNegativeCentavosSchema,
    }),
  ),
});
export type AdSpend = z.infer<typeof adSpendSchema>;

// ---------- Plan billing ----------

/** open: not paid yet (the store's balance was short); void: cancelled by eBalangay. */
export const invoiceStatusSchema = z.enum(['open', 'paid', 'void']);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

/** One per paid plan period, charged from the store's balance. Free plans have none. */
export const merchantInvoiceSchema = z.object({
  id: idSchema,
  /** e.g. INV-2026-000001 */
  number: z.string(),
  /** Plan code; null when the subscription is gone. */
  plan: z.string().nullable(),
  amountCentavos: nonNegativeCentavosSchema,
  status: invoiceStatusSchema,
  periodStart: timestampSchema.nullable(),
  periodEnd: timestampSchema.nullable(),
  dueAt: timestampSchema,
  paidAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type MerchantInvoice = z.infer<typeof merchantInvoiceSchema>;

export const merchantInvoiceQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: invoiceStatusSchema.optional(),
});

/** GET /v1/merchants/:id/billing (finance.view): the plan and what is still owed for it. */
export const merchantBillingSchema = z.object({
  /** Null until the store picks a plan. */
  plan: z
    .object({
      code: z.string(),
      /** past_due: the last invoice could not be paid from the balance; it is retried hourly. */
      status: z.enum(['trialing', 'active', 'past_due']),
      priceCentavos: nonNegativeCentavosSchema,
      periodStart: timestampSchema,
      /** Next charge; null for free plans. */
      renewsAt: timestampSchema.nullable(),
    })
    .nullable(),
  /** Open invoices. */
  amountDueCentavos: nonNegativeCentavosSchema,
});
export type MerchantBilling = z.infer<typeof merchantBillingSchema>;

/** Signed link to an invoice PDF. */
export const invoicePdfSchema = z.object({ url: z.string(), expiresAt: timestampSchema });
export type InvoicePdf = z.infer<typeof invoicePdfSchema>;

// ---------- Rider wallet and cashout ----------

/** Why a cashout is refused; sent as `details.reason` of the error. */
export const cashoutBlockSchema = z.enum([
  'below_minimum',
  'daily_amount',
  'daily_count',
  'account_cooling',
  'cod_overdue',
]);
export type CashoutBlock = z.infer<typeof cashoutBlockSchema>;

/** GET /v1/rider/wallet. The balance is negative when the rider owes a refund they fund. */
export const riderWalletSchema = walletSchema.omit({ enabled: true }).extend({
  balanceCentavos: centavosSchema,
  /** Most that can be cashed out right now, after today's limits; 0 while COD is overdue. */
  cashoutAvailableCentavos: nonNegativeCentavosSchema,
  minCashoutCentavos: nonNegativeCentavosSchema,
  dailyMaxCentavos: nonNegativeCentavosSchema,
  cashoutsLeftToday: z.number().int().nonnegative(),
  /** COD cash held past its deadline; cashouts stay blocked until it is remitted. */
  overdueCodCentavos: nonNegativeCentavosSchema,
});
export type RiderWallet = z.infer<typeof riderWalletSchema>;

export const riderWalletTransactionSchema = walletTransactionSchema.extend({
  balanceAfterCentavos: centavosSchema,
});
export type RiderWalletTransaction = z.infer<typeof riderWalletTransactionSchema>;

/** A store's balance may be negative too (e.g. a refund it funds). */
export const merchantTransactionSchema = riderWalletTransactionSchema;
export type MerchantTransaction = z.infer<typeof merchantTransactionSchema>;

/** GET /v1/rider/payouts; cursor = payout id (newest first). */
export const riderPayoutQuerySchema = cursorPageQuerySchema.extend({ cursor: idSchema.optional() });

// ---------- Admin: payouts ----------

/** shared_account: another payee uses this number. name_mismatch: not in the payee's name. */
export const payoutReviewReasonSchema = z.enum(['shared_account', 'name_mismatch']);
export type PayoutReviewReason = z.infer<typeof payoutReviewReasonSchema>;

export const adminPayoutSchema = payoutSchema.extend({
  provider: z.string(),
  reviewReasons: z.array(payoutReviewReasonSchema),
  reviewedById: idSchema.nullable(),
  reviewedAt: timestampSchema.nullable(),
});
export type AdminPayout = z.infer<typeof adminPayoutSchema>;

/** GET /v1/admin/payouts; cursor = payout id (oldest first). */
export const adminPayoutQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: payoutStatusSchema.optional(),
  payeeType: payeeTypeSchema.optional(),
  payeeId: idSchema.optional(),
  /** ready = can be sent now; review = held for a check. Both imply pending. */
  queue: z.enum(['ready', 'review']).optional(),
});

/** GET /v1/admin/payouts/:id/destination: only while sending it; every read is audit-logged. */
export const payoutDestinationSchema = z.object({
  method: payoutMethodSchema,
  bankCode: z.string().nullable(),
  accountName: z.string(),
  accountNumber: z.string(),
  amountCentavos: nonNegativeCentavosSchema,
});
export type PayoutDestination = z.infer<typeof payoutDestinationSchema>;

/** The money was sent: GCash or bank reference. */
export const completePayoutInputSchema = z.object({ reference: z.string().trim().min(4).max(100) });
export type CompletePayoutInput = z.infer<typeof completePayoutInputSchema>;

/** The payout won't be sent; the money goes back to the payee, who sees the reason. */
export const failPayoutInputSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type FailPayoutInput = z.infer<typeof failPayoutInputSchema>;
