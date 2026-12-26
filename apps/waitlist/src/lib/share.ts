import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import type { WaitlistLocale } from '@ebalangay/i18n/waitlist';
import { landingPath } from './routes';

/**
 * The personal invite link: the customer landing page in the person's language with their
 * random code. Uses siteUrl when set, else the address the site is served from.
 */
export function shareLink(siteUrl: string, origin: string, locale: WaitlistLocale, code: string) {
  const base = (siteUrl || origin).replace(/\/+$/, '');
  return `${base}${landingPath(locale, 'customer')}?ref=${encodeURIComponent(code)}`;
}

/** "...Join so our barangay opens first: [link]", or "Reserve yours: [link]" when citywide. */
export const shareText = (t: WaitlistResources, openByBarangay: boolean, link: string) =>
  fill(openByBarangay ? t.me.shareText : t.me.shareTextCitywide, { link });

export const facebookShareUrl = (link: string) =>
  `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`;
