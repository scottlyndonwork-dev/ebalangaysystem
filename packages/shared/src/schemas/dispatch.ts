import { z } from 'zod';
import {
  codRemittanceMethodSchema,
  codRemittanceStatusSchema,
  deliveryFailReasonSchema,
  deliveryLegKindSchema,
  deliveryLegStatusSchema,
  deliveryStatusSchema,
  dispatchOutcomeSchema,
  failurePayStatusSchema,
  incidentSeveritySchema,
  incidentTypeSchema,
  offerDeclineReasonSchema,
  orderStatusSchema,
} from '../enums.js';
import {
  centavosSchema,
  cursorPageQuerySchema,
  idSchema,
  latLngSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
} from './common.js';
import { jobOfferSchema } from './rider.js';

// ---------- Rider: offers ----------

export const offerParamsSchema = z.object({ offerId: idSchema });

export const declineOfferInputSchema = z.object({
  reason: offerDeclineReasonSchema,
  note: z.string().trim().max(200).optional(),
});
export type DeclineOfferInput = z.infer<typeof declineOfferInputSchema>;

/** GET /v1/rider/offers/current: the rider's open offer, if any. */
export const currentOfferSchema = z.object({ offer: jobOfferSchema.nullable() });
export type CurrentOffer = z.infer<typeof currentOfferSchema>;

// ---------- Rider: the job (a delivery with ordered legs) ----------

export const riderJobLegSchema = z.object({
  id: idSchema,
  sequence: z.number().int().nonnegative(),
  kind: deliveryLegKindSchema,
  status: deliveryLegStatusSchema,
  orderId: idSchema,
  location: latLngSchema,
  arrivedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
});
export type RiderJobLeg = z.infer<typeof riderJobLegSchema>;

export const riderJobOrderSchema = z.object({
  orderId: idSchema,
  code: z.string(),
  status: orderStatusSchema,
  version: z.number().int().nonnegative(),
  merchantName: z.string(),
  /** COD still to collect for this order, 0 when prepaid. */
  collectCentavos: nonNegativeCentavosSchema,
  /** The customer must read out a code at hand-over. */
  otpRequired: z.boolean(),
  contactless: z.boolean(),
});
export type RiderJobOrder = z.infer<typeof riderJobOrderSchema>;

export const riderJobSchema = z.object({
  deliveryId: idSchema,
  status: deliveryStatusSchema,
  version: z.number().int().nonnegative(),
  riderFeeCentavos: nonNegativeCentavosSchema,
  distanceMeters: z.number().int().nonnegative(),
  legs: z.array(riderJobLegSchema),
  orders: z.array(riderJobOrderSchema),
});
export type RiderJob = z.infer<typeof riderJobSchema>;

/** GET /v1/rider/deliveries/active: the rider's live jobs (at most the concurrency cap). */
export const riderActiveJobsSchema = z.object({ jobs: z.array(riderJobSchema) });
export type RiderActiveJobs = z.infer<typeof riderActiveJobsSchema>;

export const deliveryParamsSchema = z.object({ deliveryId: idSchema });

export const legParamsSchema = z.object({ deliveryId: idSchema, legId: idSchema });

/** Body of arrive/pickup: where the rider is (optional, for the audit trail). */
export const legActionInputSchema = z.object({ location: latLngSchema.optional() });
export type LegActionInput = z.infer<typeof legActionInputSchema>;

const multipartNumber = z.coerce.number();

/**
 * Text fields of the multipart `deliver` request (the photo is the file part, required).
 * Multipart values arrive as strings, hence the coercion.
 */
export const deliverLegFieldsSchema = z.object({
  otp: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  /** Cash the rider actually received (COD orders only). */
  collectedCentavos: z.coerce
    .number()
    .int()
    .refine(Number.isSafeInteger, 'Out of range')
    .refine((v) => v >= 0, 'Must be >= 0')
    .optional(),
  /** Required when collectedCentavos differs from what was due. */
  note: z.string().trim().max(500).optional(),
  lat: multipartNumber.min(-90).max(90).optional(),
  lng: multipartNumber.min(-180).max(180).optional(),
});
export type DeliverLegFields = z.infer<typeof deliverLegFieldsSchema>;

/** Text fields of the multipart `fail` request (photo optional). */
export const failLegFieldsSchema = z.object({
  reason: deliveryFailReasonSchema,
  note: z.string().trim().max(500).optional(),
  lat: multipartNumber.min(-90).max(90).optional(),
  lng: multipartNumber.min(-180).max(180).optional(),
});
export type FailLegFields = z.infer<typeof failLegFieldsSchema>;

// ---------- Rider: COD ----------

export const codCollectionSchema = z.object({
  id: idSchema,
  orderId: idSchema,
  orderCode: z.string(),
  dueCentavos: nonNegativeCentavosSchema,
  amountCentavos: nonNegativeCentavosSchema,
  note: z.string().nullable(),
  collectedAt: timestampSchema,
});
export type CodCollectionView = z.infer<typeof codCollectionSchema>;

/** GET /v1/rider/cod query; cursor = collection id (newest first). */
export const riderCodQuerySchema = cursorPageQuerySchema.extend({ cursor: idSchema.optional() });
export type RiderCodQuery = z.infer<typeof riderCodQuerySchema>;

/** GET /v1/rider/cod: balance + unremitted collections (cursor-paginated). */
export const codSummarySchema = z.object({
  balanceCentavos: nonNegativeCentavosSchema,
  limitCentavos: nonNegativeCentavosSchema,
  /** Sum of the rider's pending (unconfirmed) remittances. */
  pendingRemittanceCentavos: nonNegativeCentavosSchema,
  items: z.array(codCollectionSchema),
  nextCursor: z.string().nullable(),
});
export type CodSummary = z.infer<typeof codSummarySchema>;

export const createCodRemittanceInputSchema = z
  .object({
    amountCentavos: centavosSchema.refine((v) => v > 0, 'Must be > 0'),
    method: codRemittanceMethodSchema,
    /** E-wallet reference number; only GCash and Maya need one. */
    providerRef: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => !['gcash', 'maya'].includes(v.method) || v.providerRef !== undefined, {
    message: 'Reference number is required',
    path: ['providerRef'],
  });
export type CreateCodRemittanceInput = z.infer<typeof createCodRemittanceInputSchema>;

export const codRemittanceSchema = z.object({
  id: idSchema,
  riderId: idSchema,
  amountCentavos: nonNegativeCentavosSchema,
  method: codRemittanceMethodSchema,
  status: codRemittanceStatusSchema,
  providerRef: z.string().nullable(),
  createdAt: timestampSchema,
  confirmedAt: timestampSchema.nullable(),
});
export type CodRemittance = z.infer<typeof codRemittanceSchema>;

/** GET /v1/admin/cod/remittances; cursor = remittance id (oldest first). */
export const codRemittanceQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: codRemittanceStatusSchema.optional(),
  riderId: idSchema.optional(),
});
export type CodRemittanceQuery = z.infer<typeof codRemittanceQuerySchema>;

export const reviewCodRemittanceInputSchema = z.object({
  note: z.string().trim().min(1).max(500).optional(),
});
export type ReviewCodRemittanceInput = z.infer<typeof reviewCodRemittanceInputSchema>;

/** Rejecting needs a reason (sent to the rider). */
export const rejectCodRemittanceInputSchema = z.object({
  note: z.string().trim().min(1).max(500),
});
export type RejectCodRemittanceInput = z.infer<typeof rejectCodRemittanceInputSchema>;

// ---------- Rider: wellness + incidents ----------

/** POST /v1/rider/safety/ok: answers an "Are you okay?" check. */
export const safetyOkInputSchema = z.object({ deliveryId: idSchema.optional() });
export type SafetyOkInput = z.infer<typeof safetyOkInputSchema>;

export const createIncidentInputSchema = z.object({
  orderId: idSchema.optional(),
  type: incidentTypeSchema,
  severity: incidentSeveritySchema.default('medium'),
  description: z.string().trim().min(1).max(1000),
  location: latLngSchema.optional(),
});
export type CreateIncidentInput = z.infer<typeof createIncidentInputSchema>;

export const riderIncidentSchema = z.object({
  id: idSchema,
  riderId: idSchema,
  orderId: idSchema.nullable(),
  type: incidentTypeSchema,
  severity: incidentSeveritySchema,
  description: z.string(),
  location: latLngSchema.nullable(),
  status: z.enum(['open', 'investigating', 'resolved']),
  createdAt: timestampSchema,
});
export type RiderIncidentView = z.infer<typeof riderIncidentSchema>;

// ---------- Admin: dispatch ----------

export const dispatchQueueQuerySchema = cursorPageQuerySchema.extend({
  /** Delivery id (time-ordered UUIDv7): the queue runs oldest first. */
  cursor: idSchema.optional(),
  state: z.enum(['all', 'searching', 'escalated']).default('all'),
  zoneId: idSchema.optional(),
});
export type DispatchQueueQuery = z.infer<typeof dispatchQueueQuerySchema>;

export const dispatchQueueItemSchema = z.object({
  deliveryId: idSchema,
  zoneId: idSchema.nullable(),
  status: deliveryStatusSchema,
  searchStartedAt: timestampSchema.nullable(),
  searchRadiusM: z.number().int().nonnegative().nullable(),
  escalatedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  offersMade: z.number().int().nonnegative(),
  orders: z.array(
    z.object({
      orderId: idSchema,
      code: z.string(),
      status: orderStatusSchema,
      merchantName: z.string(),
    }),
  ),
});
export type DispatchQueueItem = z.infer<typeof dispatchQueueItemSchema>;

export const dispatchAttemptSchema = z.object({
  id: idSchema,
  deliveryId: idSchema,
  orderId: idSchema.nullable(),
  riderId: idSchema.nullable(),
  offerId: idSchema.nullable(),
  round: z.number().int().positive(),
  radiusM: z.number().int().nonnegative(),
  rank: z.number().int().positive().nullable(),
  distanceM: z.number().int().nonnegative().nullable(),
  outcome: dispatchOutcomeSchema,
  reason: z.string().nullable(),
  startedAt: timestampSchema,
  endedAt: timestampSchema.nullable(),
});
export type DispatchAttemptView = z.infer<typeof dispatchAttemptSchema>;

/** GET /v1/admin/deliveries/:id/attempts: oldest first; cursor = attempt id. */
export const dispatchAttemptQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
});
export type DispatchAttemptQuery = z.infer<typeof dispatchAttemptQuerySchema>;

/** POST /v1/admin/deliveries/:id/assign — assign, or reassign before pickup. */
export const adminAssignRiderInputSchema = z.object({
  riderId: idSchema,
  reason: z.string().trim().min(1).max(500),
});
export type AdminAssignRiderInput = z.infer<typeof adminAssignRiderInputSchema>;

/** POST /v1/admin/orders/:id/require-otp */
export const requireDeliveryOtpInputSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
export type RequireDeliveryOtpInput = z.infer<typeof requireDeliveryOtpInputSchema>;

/** An order that failed after pickup, and what the platform pays for it. */
export const failedDeliverySchema = z.object({
  orderId: idSchema,
  code: z.string(),
  merchantId: idSchema,
  riderId: idSchema.nullable(),
  customerId: idSchema.nullable(),
  reason: z.string().nullable(),
  status: failurePayStatusSchema,
  /** Paid, or on offer while in review. */
  riderPayCentavos: nonNegativeCentavosSchema,
  storePayCentavos: nonNegativeCentavosSchema,
  failedAt: timestampSchema.nullable(),
});
export type FailedDelivery = z.infer<typeof failedDeliverySchema>;

/** GET /v1/admin/failed-deliveries; cursor = order id (oldest first). */
export const failedDeliveryQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: failurePayStatusSchema.default('review'),
  riderId: idSchema.optional(),
});
export type FailedDeliveryQuery = z.infer<typeof failedDeliveryQuerySchema>;

/** POST /v1/admin/failed-deliveries/:id/decide. The rider sees the note when not paid. */
export const decideFailedDeliveryInputSchema = z.object({
  payRider: z.boolean(),
  payStore: z.boolean(),
  note: z.string().trim().min(3).max(500),
});
export type DecideFailedDeliveryInput = z.infer<typeof decideFailedDeliveryInputSchema>;

/** PATCH /v1/admin/riders/:id/trust-score — null clears the override. */
export const riderTrustScoreOverrideInputSchema = z.object({
  score: z.number().int().min(0).max(100).nullable(),
  note: z.string().trim().min(1).max(500),
});
export type RiderTrustScoreOverrideInput = z.infer<typeof riderTrustScoreOverrideInputSchema>;

export const riderTrustScoreSchema = z.object({
  riderId: idSchema,
  /** Nightly computed score. */
  trustScore: z.number().int().min(0).max(100),
  trustScoreOverride: z.number().int().min(0).max(100).nullable(),
  /** What dispatch uses: the override when set, else the computed score. */
  effectiveTrustScore: z.number().int().min(0).max(100),
});
export type RiderTrustScore = z.infer<typeof riderTrustScoreSchema>;
