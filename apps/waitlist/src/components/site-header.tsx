import type { WaitlistLocale, WaitlistResources } from '@ebalangay/i18n/waitlist';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from './logo';

/** Logo, the language switch (only when Bisaya is on) and one action. No menu. */
export function SiteHeader({
  t,
  homeHref,
  language,
  action,
}: {
  t: WaitlistResources;
  homeHref: string;
  /** Links to this page in each language; leave out to hide the switch. */
  language?: { current: WaitlistLocale; hrefs: Record<WaitlistLocale, string> };
  action?: ReactNode;
}) {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-1 sm:px-6">
      <Logo href={homeHref} label={t.header.logo} />
      <div className="flex items-center gap-2">
        {language && (
          <nav aria-label={t.header.language} className="flex items-center text-[0.95rem]">
            {(['en', 'ceb'] as const).map((locale, i) => (
              <span key={locale} className="flex items-center">
                {i > 0 && (
                  <span aria-hidden className="text-ink/40">
                    |
                  </span>
                )}
                <Link
                  href={language.hrefs[locale]}
                  hrefLang={locale}
                  lang={locale}
                  aria-current={language.current === locale ? 'true' : undefined}
                  className={`flex min-h-12 items-center px-2 ${
                    language.current === locale
                      ? 'font-bold underline underline-offset-4'
                      : 'text-sky-deep'
                  }`}
                >
                  {locale === 'en' ? t.header.english : t.header.bisaya}
                </Link>
              </span>
            ))}
          </nav>
        )}
        {action}
      </div>
    </header>
  );
}
