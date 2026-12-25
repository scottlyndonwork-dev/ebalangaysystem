import { z } from 'zod';

/** The two roles someone can reserve on the waitlist site. */
export const WAITLIST_ROLES = ['customer', 'merchant_owner'] as const;
export type WaitlistRole = (typeof WAITLIST_ROLES)[number];
export const waitlistRoleSchema = z.enum(WAITLIST_ROLES);

/** Order shown in the waitlist business type picker. Not the merchant business_type: mapped at opening. */
export const WAITLIST_BUSINESS_TYPES = [
  'sari_sari',
  'restaurant',
  'grocery',
  'pharmacy',
  'retail',
  'hardware',
  'home_food',
  'services',
  'other',
] as const;
export type WaitlistBusinessType = (typeof WAITLIST_BUSINESS_TYPES)[number];
export const waitlistBusinessTypeSchema = z.enum(WAITLIST_BUSINESS_TYPES);

/** Separate choices: refusing marketing or research contact never blocks the account. */
export const CONSENT_PURPOSES = ['terms_privacy', 'marketing', 'research_contact'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];
export const consentPurposeSchema = z.enum(CONSENT_PURPOSES);

/** Bump when the wording people agree to changes; stored with every consent row. */
export const WAITLIST_CONSENT_VERSION = 'waitlist-2026-12-26';

export const WAITLIST_EVENTS = [
  'landing_viewed',
  'role_switched',
  'number_submitted',
  'code_verified',
  'details_completed',
  'survey_started',
  'question_answered',
  'survey_skipped',
  'survey_completed',
  'share_tapped',
] as const;
export type WaitlistEventName = (typeof WAITLIST_EVENTS)[number];
export const waitlistEventNameSchema = z.enum(WAITLIST_EVENTS);

/** Stands in for a barangay code when someone lives outside Butuan City. */
export const OUTSIDE_BUTUAN = 'outside';
