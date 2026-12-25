/**
 * Waitlist site strings on their own, so the site ships only these and not every app's copy.
 * Interpolation uses the same {{name}} placeholders as i18next.
 */
import { waitlistCeb } from './locales/waitlist/ceb.js';
import { waitlistEn, type WaitlistResources } from './locales/waitlist/en.js';

export type { WaitlistResources };
export { waitlistPrivacyEn, waitlistTermsEn } from './locales/waitlist/legal-en.js';
export type { LegalDoc, LegalSection } from './locales/waitlist/legal-en.js';
export const WAITLIST_LOCALES = ['en', 'ceb'] as const;
export type WaitlistLocale = (typeof WAITLIST_LOCALES)[number];

const bundles: Record<WaitlistLocale, WaitlistResources> = {
  en: waitlistEn,
  // Same keys as English; the cast only widens literal string types.
  ceb: waitlistCeb as unknown as WaitlistResources,
};

export const waitlistStrings = (locale: WaitlistLocale): WaitlistResources => bundles[locale];

/** Fills {{name}} placeholders; unknown ones are left as they are. */
export function fill(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole,
  );
}
