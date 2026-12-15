import { z } from 'zod';
import {
  cursorPageQuerySchema,
  idSchema,
  nonNegativeCentavosSchema,
  timestampSchema,
} from './common.js';

export const referralKindSchema = z.enum(['customer', 'rider', 'merchant']);
export type ReferralKind = z.infer<typeof referralKindSchema>;

export const referralStatusSchema = z.enum(['pending', 'review', 'rewarded', 'rejected']);
export type ReferralStatus = z.infer<typeof referralStatusSchema>;

/** Why an admin looks at a referral before it is paid. */
export const referralFlagSchema = z.enum([
  'same_device',
  'same_phone',
  'same_payout_account',
  /** Another person brought in by the same referrer used this device. */
  'device_reused',
  /** The referrer's account, rider profile or store is no longer active. */
  'referrer_inactive',
]);
export type ReferralFlag = z.infer<typeof referralFlagSchema>;

/** GET .../referral: the code to share and what it earns. */
export const referralOverviewSchema = z.object({
  kind: referralKindSchema,
  code: z.string(),
  /** Customers: the referrer and the new customer each get these points. */
  rewardPoints: z.number().int().nonnegative(),
  /** Riders and stores: paid to the referrer's balance. */
  rewardCentavos: nonNegativeCentavosSchema,
  /** Delivered orders the new member needs first. */
  ordersNeeded: z.number().int().positive(),
  pendingCount: z.number().int().nonnegative(),
  rewardedCount: z.number().int().nonnegative(),
  /** Already came in through someone's code, so another can't be entered. */
  wasReferred: z.boolean(),
});
export type ReferralOverview = z.infer<typeof referralOverviewSchema>;

export const applyReferralInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{4,16}$/, 'Check the code'),
});
export type ApplyReferralInput = z.input<typeof applyReferralInputSchema>;

/** One invited person or store, as the referrer sees it. */
export const referralSchema = z.object({
  id: idSchema,
  kind: referralKindSchema,
  /** First name and initial, or the store's name. */
  name: z.string(),
  /** A referral under review shows as pending. */
  status: referralStatusSchema.exclude(['review']),
  createdAt: timestampSchema,
  rewardedAt: timestampSchema.nullable(),
});
export type Referral = z.infer<typeof referralSchema>;
export const referralsQuerySchema = cursorPageQuerySchema.extend({ cursor: idSchema.optional() });

export const adminReferralSchema = z.object({
  id: idSchema,
  kind: referralKindSchema,
  status: referralStatusSchema,
  code: z.string(),
  referrerId: idSchema,
  referrerName: z.string(),
  refereeId: idSchema,
  refereeName: z.string(),
  referrerMerchantId: idSchema.nullable(),
  refereeMerchantId: idSchema.nullable(),
  flagReasons: z.array(referralFlagSchema),
  rewardPoints: z.number().int().nonnegative(),
  rewardCentavos: nonNegativeCentavosSchema,
  qualifiedAt: timestampSchema.nullable(),
  rewardedAt: timestampSchema.nullable(),
  reviewedAt: timestampSchema.nullable(),
  reviewNote: z.string().nullable(),
  createdAt: timestampSchema,
});
export type AdminReferral = z.infer<typeof adminReferralSchema>;
export const adminReferralsQuerySchema = cursorPageQuerySchema.extend({
  cursor: idSchema.optional(),
  status: referralStatusSchema.default('review'),
  kind: referralKindSchema.optional(),
});

/** Approved: paid within a few minutes. */
export const decideReferralInputSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().min(3).max(500),
});
export type DecideReferralInput = z.infer<typeof decideReferralInputSchema>;
