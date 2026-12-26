import { z } from 'zod';
import { phPhoneTextSchema } from '../schemas/common.js';
import { isButuanBarangay } from './barangays.js';
import { waitlistBusinessTypeSchema, waitlistRoleSchema } from './constants.js';

/** Languages the waitlist site is written in. */
export const waitlistLocaleSchema = z.enum(['en', 'ceb']);

/** Why a code request was refused, so the site can show the right message. */
export const OTP_LIMIT_REASONS = ['resend_wait', 'too_many'] as const;
export type OtpLimitReason = (typeof OTP_LIMIT_REASONS)[number];

const shortText = (max: number) => z.string().trim().min(1).max(max);

export const waitlistCodeInputSchema = z.object({
  phone: phPhoneTextSchema,
  /** Cloudflare Turnstile token; required when the API has a Turnstile secret. */
  turnstileToken: z.string().max(2048).optional(),
  locale: waitlistLocaleSchema.default('en'),
});
export type WaitlistCodeInput = z.input<typeof waitlistCodeInputSchema>;

export const waitlistCodeResponseSchema = z.object({
  expiresInSeconds: z.number().int(),
  resendAfterSeconds: z.number().int(),
});
export type WaitlistCodeResponse = z.infer<typeof waitlistCodeResponseSchema>;

/** utm_source, utm_campaign and the referral code kept from the first visit. */
export const waitlistAttributionSchema = z.object({
  source: z.string().trim().max(64).optional(),
  campaign: z.string().trim().max(64).optional(),
  ref: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4,16}$/)
    .optional(),
});
export type WaitlistAttribution = z.infer<typeof waitlistAttributionSchema>;

export const waitlistVerifyInputSchema = z.object({
  phone: phPhoneTextSchema,
  code: z.string().regex(/^\d{6}$/),
  /** join: creates the account or adds the role. login: only signs in an existing one. */
  mode: z.enum(['join', 'login']),
  role: waitlistRoleSchema.default('customer'),
  locale: waitlistLocaleSchema.default('en'),
  attribution: waitlistAttributionSchema.optional(),
});
export type WaitlistVerifyInput = z.input<typeof waitlistVerifyInputSchema>;

export const WAITLIST_NEXT_STEPS = ['details', 'questions', 'me'] as const;
export const waitlistNextStepSchema = z.enum(WAITLIST_NEXT_STEPS);
export type WaitlistNextStep = z.infer<typeof waitlistNextStepSchema>;

export const waitlistVerifyResponseSchema = z.discriminatedUnion('registered', [
  z.object({
    registered: z.literal(true),
    /** Shown only now, after the code: "You're already on the list. Welcome back." */
    alreadyRegistered: z.boolean(),
    next: waitlistNextStepSchema,
  }),
  /** Login with a number that never joined. No session is made. */
  z.object({ registered: z.literal(false) }),
]);
export type WaitlistVerifyResponse = z.infer<typeof waitlistVerifyResponseSchema>;

export const waitlistDetailsInputSchema = z
  .object({
    firstName: shortText(50),
    /** A PSGC code from BUTUAN_BARANGAYS, or null with outsideCity. */
    barangayCode: z.string().nullable().default(null),
    outsideCity: shortText(80).nullable().default(null),
    alsoBusiness: z.boolean().default(false),
    businessName: shortText(80).nullable().default(null),
    businessType: waitlistBusinessTypeSchema.nullable().default(null),
    email: z
      .union([z.literal(''), z.email().max(254)])
      .nullable()
      .default(null)
      .transform((v) => (v ? v.toLowerCase() : null)),
    news: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (!v.barangayCode === !v.outsideCity) {
      ctx.addIssue({ code: 'custom', path: ['barangayCode'], message: 'Choose a barangay' });
    } else if (v.barangayCode && !isButuanBarangay(v.barangayCode)) {
      ctx.addIssue({ code: 'custom', path: ['barangayCode'], message: 'Unknown barangay' });
    }
  });
export type WaitlistDetailsInput = z.input<typeof waitlistDetailsInputSchema>;

export const waitlistMeSchema = z.object({
  /** Like +63 917 *** **67; the full number never leaves the API in this response. */
  phoneMasked: z.string(),
  firstName: z.string(),
  email: z.string().nullable(),
  signups: z.array(z.object({ role: waitlistRoleSchema, number: z.number().int() })),
  signupRole: waitlistRoleSchema,
  barangayCode: z.string().nullable(),
  outsideCity: z.string().nullable(),
  businessName: z.string().nullable(),
  businessType: waitlistBusinessTypeSchema.nullable(),
  news: z.boolean(),
  detailsCompleted: z.boolean(),
  next: waitlistNextStepSchema,
  /** For the personal invite link (?ref=). Random, never a number or user id. */
  shareCode: z.string().nullable(),
  /**
   * Verified accounts in the person's barangay; null outside Butuan. people: everyone who
   * joined. customers: those with the customer role. The site hides counts below its minimum.
   */
  barangayCount: z.object({ people: z.number().int(), customers: z.number().int() }).nullable(),
  /** Questionnaire state per role the person joined with. */
  surveys: z.array(
    z.object({ role: waitlistRoleSchema, state: z.enum(['none', 'started', 'completed']) }),
  ),
});
export type WaitlistMe = z.infer<typeof waitlistMeSchema>;

export const waitlistNewsInputSchema = z.object({ news: z.boolean() });
export type WaitlistNewsInput = z.infer<typeof waitlistNewsInputSchema>;
