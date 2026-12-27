'use client';

import type { WaitlistLocale, WaitlistResources } from '@ebalangay/i18n/waitlist';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../button';
import { Logo } from '../logo';
import { CloseIcon, MenuIcon } from './icons';

export const SECTION_IDS = {
  home: 'top',
  features: 'features',
  business: 'business',
  about: 'about',
} as const;

/** Sticky white bar: logo, four section links (a menu button on small screens) and one action. */
export function LandingHeader({
  t,
  homeHref,
  language,
  onReserve,
}: {
  t: WaitlistResources;
  homeHref: string;
  language?: { current: WaitlistLocale; hrefs: Record<WaitlistLocale, string> };
  onReserve: () => void;
}) {
  const n = t.landing.nav;
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuId = useId();
  const firstLink = useRef<HTMLAnchorElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const links = [
    { id: SECTION_IDS.home, label: n.home },
    { id: SECTION_IDS.features, label: n.features },
    { id: SECTION_IDS.business, label: n.business },
    { id: SECTION_IDS.about, label: n.about },
  ];

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    firstLink.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const languageLinks = language && (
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
  );

  return (
    <header
      className={`sticky top-0 z-30 border-b bg-white transition-shadow duration-200 ${
        scrolled || open ? 'border-line shadow-card' : 'border-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:h-[4.5rem]">
        <Logo href={homeHref} label={t.header.logo} />

        <nav aria-label={n.label} className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {links.map((l) => (
              <li key={l.id}>
                <a
                  href={`#${l.id}`}
                  className="relative flex min-h-12 items-center rounded-lg px-4 font-medium text-ink transition-colors after:absolute after:inset-x-4 after:bottom-2 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-sky-deep after:transition-transform hover:text-sky-deep hover:after:scale-x-100"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden lg:block">{languageLinks}</div>
          <Button
            onClick={onReserve}
            className="rounded-full px-5 whitespace-nowrap shadow-card hover:-translate-y-px max-sm:hidden"
          >
            {t.header.reserve}
          </Button>
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? n.close : n.open}
            onClick={() => setOpen((o) => !o)}
            className="flex size-12 items-center justify-center rounded-lg text-ink hover:bg-sky-pale lg:hidden"
          >
            {open ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>

      <div id={menuId} hidden={!open} className="border-t border-line bg-white lg:hidden">
        <nav aria-label={n.label} className="mx-auto max-w-7xl px-4 py-2 sm:px-6">
          <ul className="flex flex-col">
            {links.map((l, i) => (
              <li key={l.id}>
                <a
                  ref={i === 0 ? firstLink : undefined}
                  href={`#${l.id}`}
                  onClick={() => setOpen(false)}
                  className="flex min-h-12 items-center rounded-lg px-2 text-lg font-medium hover:bg-sky-pale hover:text-sky-deep"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          {languageLinks && <div className="mt-1 border-t border-line pt-1">{languageLinks}</div>}
        </nav>
      </div>
    </header>
  );
}
