import type { WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';

/** Landing page path for a language and a role: /, /negosyo, /ceb, /ceb/negosyo. */
export function landingPath(locale: WaitlistLocale, role: WaitlistRole): string {
  const base = locale === 'en' ? '' : `/${locale}`;
  return role === 'merchant_owner' ? `${base}/negosyo` : base || '/';
}

/** Legal pages exist in English only until the reviewed text is translated. */
export const PRIVACY_PATH = '/privacy';
export const TERMS_PATH = '/terms';

const prefix = (locale: WaitlistLocale) => (locale === 'en' ? '' : `/${locale}`);
export const joinPath = (locale: WaitlistLocale) => `${prefix(locale)}/join`;
export const loginPath = (locale: WaitlistLocale) => `${prefix(locale)}/login`;
export const questionsPath = (locale: WaitlistLocale) => `${prefix(locale)}/join/questions`;
export const mePath = (locale: WaitlistLocale) => `${prefix(locale)}/me`;
