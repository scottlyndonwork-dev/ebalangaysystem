import { z } from 'zod';
import { idSchema, nonNegativeCentavosSchema, timestampSchema } from './common.js';

const scoreSchema = z.number().int().min(0).max(100);

/** Null clears the override. */
export const trustOverrideInputSchema = z.object({
  score: scoreSchema.nullable(),
  note: z.string().trim().min(1).max(500),
});
export type TrustOverrideInput = z.infer<typeof trustOverrideInputSchema>;

const trustScoreFields = {
  /** Nightly computed score. */
  trustScore: scoreSchema,
  trustScoreOverride: scoreSchema.nullable(),
  /** What the platform uses: the override when set, else the computed score. */
  effectiveTrustScore: scoreSchema,
};

export const merchantTrustSchema = z.object({ merchantId: idSchema, ...trustScoreFields });
export type MerchantTrust = z.infer<typeof merchantTrustSchema>;

export const customerTrustSchema = z.object({
  userId: idSchema,
  ...trustScoreFields,
  trustScoreUpdatedAt: timestampSchema.nullable(),
  codBlockedAt: timestampSchema.nullable(),
  /** Largest cash amount of one order; 0 while blocked. */
  codLimitCentavos: nonNegativeCentavosSchema,
  /** Failed deliveries currently counting toward a block. */
  recentFailures: z.number().int().nonnegative(),
});
export type CustomerTrust = z.infer<typeof customerTrustSchema>;

export const codBlockInputSchema = z.object({
  blocked: z.boolean(),
  note: z.string().trim().min(3).max(500),
});
export type CodBlockInput = z.infer<typeof codBlockInputSchema>;

/** Whether this order can be paid in cash. Also the details of a COD_UNAVAILABLE error. */
export const codTermsSchema = z.object({
  available: z.boolean(),
  limitCentavos: nonNegativeCentavosSchema,
  reason: z.enum(['blocked', 'over_limit']).nullable(),
});
export type CodTerms = z.infer<typeof codTermsSchema>;
