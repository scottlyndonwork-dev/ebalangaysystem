import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { siteConfig } from '../../site.config';
import { landingPath } from './routes';

type Languages = NonNullable<NonNullable<Metadata['alternates']>['languages']>;

/** Absolute links need siteUrl; until it is set they are left out rather than pointing nowhere. */
export const metadataBase = siteConfig.siteUrl ? new URL(siteConfig.siteUrl) : undefined;

export function landingMetadata(locale: WaitlistLocale, role: WaitlistRole): Metadata {
  const t = waitlistStrings(locale);
  const business = role === 'merchant_owner';
  const title = business ? t.meta.businessTitle : t.meta.customerTitle;
  const description = business ? t.meta.businessDescription : t.meta.customerDescription;
  const path = landingPath(locale, role);
  const hidden = locale !== 'en' && !siteConfig.bisayaEnabled;
  return {
    title: { absolute: title },
    description,
    ...(metadataBase && {
      alternates: {
        canonical: path,
        ...(siteConfig.bisayaEnabled && {
          // Next's list of language codes has no Cebuano; the hreflang value is still valid.
          languages: { en: landingPath('en', role), ceb: landingPath('ceb', role) } as Languages,
        }),
      },
    }),
    openGraph: {
      title,
      description,
      siteName: t.meta.siteName,
      type: 'website',
      locale: locale === 'en' ? 'en_PH' : 'ceb_PH',
      ...(metadataBase && { url: path }),
    },
    twitter: { card: 'summary_large_image', title, description },
    // Bisaya pages exist for review but stay out of search until the language is switched on.
    ...(hidden && { robots: { index: false, follow: false } }),
  };
}
