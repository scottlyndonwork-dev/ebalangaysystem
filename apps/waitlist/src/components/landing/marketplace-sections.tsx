'use client';

import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { siteConfig } from '../../../site.config';
import { Button } from '../button';
import { Logo } from '../logo';
import { ArrowIcon, BagIcon, BoxIcon, CheckCircleIcon, ScooterIcon, StoreIcon } from './icons';
import { SECTION_IDS } from './landing-header';
import { photos } from '@/lib/photos';
import { landingPath, PRIVACY_PATH, TERMS_PATH } from '@/lib/routes';

/**
 * Rises once when it first scrolls into view. Content already on screen at load is left alone,
 * so nothing above the fold starts hidden, and without JavaScript everything simply shows.
 */
export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'idle' | 'wait' | 'in'>('idle');
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setState('wait');
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setState('in');
        io.disconnect();
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const motion = state === 'wait' ? 'reveal-wait' : state === 'in' ? 'reveal-in' : '';
  return (
    <div ref={ref} className={`${motion} ${className}`}>
      {children}
    </div>
  );
}

export function HowEbalangay({ t, business }: { t: WaitlistResources; business: boolean }) {
  const h = t.landing.how;
  const b = t.how.business;
  const steps = business
    ? [
        { ...b.s1, icon: <StoreIcon className="size-8" /> },
        { ...b.s2, icon: <BagIcon className="size-8" /> },
        {
          ...(siteConfig.supplierOrderingTag === 'later' ? b.s3Later : b.s3),
          icon: <BoxIcon className="size-8" />,
        },
      ]
    : [
        { ...h.s1, icon: <StoreIcon className="size-8" /> },
        { ...h.s2, icon: <BagIcon className="size-8" /> },
        { ...h.s3, icon: <ScooterIcon className="size-8" /> },
      ];
  return (
    <section aria-labelledby="how" className="bg-white">
      <Reveal className="mx-auto max-w-7xl px-4 py-14 sm:px-6 md:py-20">
        <div className="flex items-center justify-center gap-4">
          <span aria-hidden className="hidden h-px w-16 bg-sky/50 sm:block" />
          <h2
            id="how"
            className="text-center text-[1.75rem] leading-tight font-bold tracking-tight md:text-[2.25rem]"
          >
            {h.title}
          </h2>
          <span aria-hidden className="hidden h-px w-16 bg-sky/50 sm:block" />
        </div>
        <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-0 md:divide-x md:divide-sky/30">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-5 md:px-8 md:first:pl-0 md:last:pr-0">
              <span
                aria-hidden
                className="flex size-[4.5rem] shrink-0 items-center justify-center rounded-full bg-sky-pale text-sky"
              >
                {s.icon}
              </span>
              <div>
                <h3 className="text-lg leading-snug font-bold">
                  <span className="sr-only">{fill(t.how.step, { n: i + 1 })}: </span>
                  <span aria-hidden>{i + 1}. </span>
                  {s.title}
                </h3>
                <p className="mt-1 leading-snug text-muted">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Reveal>
    </section>
  );
}

export function PartnerBanner({ t, onPartner }: { t: WaitlistResources; onPartner: () => void }) {
  const p = t.landing.partner;
  const photo = photos.partner;
  return (
    <section id={SECTION_IDS.business} aria-labelledby="partner" className="bg-white">
      <Reveal className="mx-auto max-w-7xl px-4 pb-14 sm:px-6 md:pb-20">
        <div className="grid overflow-hidden rounded-[var(--radius-panel)] border border-line bg-sky-pale shadow-card lg:grid-cols-[0.85fr_1.25fr_0.9fr]">
          <div className="relative min-h-52 bg-sky-deep/10 lg:min-h-full">
            {photo ? (
              <Image
                src={photo.src}
                alt={photo.alt}
                fill
                sizes="(min-width: 1024px) 30vw, 100vw"
                className="object-cover"
              />
            ) : (
              <StorefrontArt />
            )}
          </div>

          <div className="px-6 py-8 sm:px-8 lg:py-10">
            <h2
              id="partner"
              className="text-[1.75rem] leading-tight font-bold tracking-tight md:text-[2rem]"
            >
              {p.title}
            </h2>
            <p className="mt-2 max-w-lg text-[1.0625rem] leading-snug">{p.body}</p>
            <ul className="mt-4 flex flex-col gap-2">
              {[p.b1, p.b2, p.b3].map((b) => (
                <li key={b} className="flex items-center gap-2 font-medium">
                  <CheckCircleIcon className="size-5 text-sky" strokeWidth={2} />
                  {b}
                </li>
              ))}
            </ul>
            <Button
              variant="outline"
              onClick={onPartner}
              className="mt-6 gap-2 rounded-full px-7 hover:-translate-y-px max-sm:w-full"
            >
              {p.button}
              <ArrowIcon className="size-5" strokeWidth={2.2} />
            </Button>
          </div>

          <div className="relative flex min-h-44 flex-col justify-center overflow-hidden px-6 pt-6 pb-24 lg:px-8">
            <p className="relative z-10 -rotate-6 text-[2rem] leading-[1.05] font-extrabold tracking-tight text-deep italic">
              {p.slogan1}
              <br />
              {p.slogan2}
              <span aria-hidden className="mt-2 block h-1.5 w-3/4 rounded-full bg-accent" />
            </p>
            <ButuanSkyline />
          </div>
        </div>
      </Reveal>
    </section>
  );
}

/** Stand-in until a real photo is set in lib/photos.ts: a flat sari-sari store front. */
function StorefrontArt() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 320 240"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full"
    >
      <rect width="320" height="240" fill="#E6F5FC" />
      <rect x="0" y="196" width="320" height="44" fill="#BAE6FD" />
      <rect x="48" y="78" width="224" height="122" fill="#FFFFFF" />
      <path d="M36 78h248l-16-34H52z" fill="#0876A9" />
      <path
        d="M78 44l-8 34M110 44l-4 34M142 44l-2 34M178 44l2 34M210 44l4 34M242 44l8 34"
        stroke="#FFFFFF"
        strokeWidth="9"
      />
      <rect
        x="66"
        y="98"
        width="118"
        height="70"
        rx="4"
        fill="#E6F5FC"
        stroke="#0876A9"
        strokeWidth="3"
      />
      <path d="M74 120h102M74 146h102" stroke="#0876A9" strokeWidth="3" />
      <g fill="#05B2FF">
        <rect x="80" y="104" width="14" height="14" rx="2" />
        <rect x="100" y="106" width="10" height="12" rx="2" fill="#FBBF24" />
        <rect x="116" y="104" width="14" height="14" rx="2" />
        <rect x="136" y="106" width="12" height="12" rx="2" fill="#16A34A" />
        <rect x="154" y="104" width="14" height="14" rx="2" />
        <rect x="82" y="128" width="12" height="16" rx="2" fill="#DC2626" />
        <rect x="100" y="130" width="14" height="14" rx="2" />
        <rect x="120" y="128" width="12" height="16" rx="2" fill="#FBBF24" />
        <rect x="140" y="130" width="14" height="14" rx="2" />
      </g>
      <rect x="200" y="104" width="52" height="96" fill="#0876A9" />
      <circle cx="242" cy="154" r="3" fill="#FBBF24" />
    </svg>
  );
}

/** A light outline of a cable-stayed bridge and a balangay on the river. Decoration only. */
function ButuanSkyline() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 300 110"
      preserveAspectRatio="xMaxYMax meet"
      className="absolute right-0 bottom-0 h-28 w-full text-sky-deep/35"
    >
      <path d="M0 96c40-6 80 6 120 0s80-6 120 0 50 4 60 2v12H0z" fill="currentColor" opacity=".6" />
      <g stroke="currentColor" strokeWidth="2" fill="none">
        <path d="M198 92V20M222 92V20M198 46h24" strokeWidth="5" />
        <path d="M198 26 140 84M198 34 156 84M198 42 172 84M222 26l58 58M222 34l42 50M222 42l26 42" />
        <path d="M120 84h180" strokeWidth="3" />
      </g>
      <path d="M40 86q24 10 56 0l-4 6q-24 7-48 0z" fill="currentColor" />
      <path d="M68 86V62l14 18z" fill="currentColor" />
    </svg>
  );
}

export function LandingFooter({
  t,
  locale,
  business,
  onReserve,
}: {
  t: WaitlistResources;
  locale: 'en' | 'ceb';
  business: boolean;
  onReserve: () => void;
}) {
  const f = t.landing.footer;
  const n = t.landing.nav;
  const { contactEmail, facebookUrl, legalName } = siteConfig;
  const link =
    'inline-flex min-h-11 items-center hover:text-sky-deep hover:underline underline-offset-4';
  const heading = 'mb-2 text-sm font-bold tracking-wide text-ink uppercase';
  return (
    <footer className="border-t border-line bg-mist">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo href={landingPath(locale, 'customer')} label={t.header.logo} />
          <p className="mt-3 max-w-xs leading-snug text-muted">{f.about}</p>
          <p className="mt-3 font-semibold text-deep">{t.landing.tagline}</p>
        </div>
        <nav aria-labelledby="footer-quick">
          <h2 id="footer-quick" className={heading}>
            {f.quick}
          </h2>
          <ul>
            <li>
              <a href={`#${SECTION_IDS.home}`} className={link}>
                {n.home}
              </a>
            </li>
            <li>
              <a href={`#${SECTION_IDS.features}`} className={link}>
                {n.features}
              </a>
            </li>
            <li>
              <Link
                href={landingPath(locale, business ? 'customer' : 'merchant_owner')}
                className={link}
              >
                {business ? n.customers : n.business}
              </Link>
            </li>
            <li>
              <a href={`#${SECTION_IDS.about}`} className={link}>
                {n.about}
              </a>
            </li>
          </ul>
        </nav>
        <div>
          <h2 className={heading}>{f.customers}</h2>
          <ul>
            <li>
              {business ? (
                <Link href={landingPath(locale, 'customer')} className={link}>
                  {t.landing.cross.toCustomerLink}
                </Link>
              ) : (
                <button type="button" onClick={onReserve} className={link}>
                  {f.reserve}
                </button>
              )}
            </li>
            <li>
              <a href="#faq" className={link}>
                {f.faq}
              </a>
            </li>
          </ul>
          <h2 className={`${heading} mt-6`}>{f.owners}</h2>
          <ul>
            <li>
              <Link href={landingPath(locale, 'merchant_owner')} className={link}>
                {f.businessPage}
              </Link>
            </li>
            {business && (
              <li>
                <button type="button" onClick={onReserve} className={link}>
                  {f.partner}
                </button>
              </li>
            )}
          </ul>
        </div>
        <div>
          <h2 className={heading}>{f.contact}</h2>
          {contactEmail ? (
            <a href={`mailto:${contactEmail}`} className={link}>
              {contactEmail}
            </a>
          ) : (
            <p className="text-muted">{f.contactSoon}</p>
          )}
          {facebookUrl && (
            <a href={facebookUrl} rel="noopener noreferrer" className={`${link} mt-1`}>
              {t.footer.facebook}
            </a>
          )}
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-[0.95rem] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            {fill(f.rights, { year: new Date().getFullYear(), name: legalName || t.meta.siteName })}
          </p>
          <ul className="flex flex-wrap gap-x-5">
            <li>
              <Link href={TERMS_PATH} className={link}>
                {f.terms}
              </Link>
            </li>
            <li>
              <Link href={PRIVACY_PATH} className={link}>
                {f.privacy}
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}

/** One quiet line pointing to the other waitlist, so each page can be advertised on its own. */
export function CrossLink({
  t,
  locale,
  business,
}: {
  t: WaitlistResources;
  locale: 'en' | 'ceb';
  business: boolean;
}) {
  const c = t.landing.cross;
  return (
    <aside className="border-t border-line bg-white">
      <p className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-6 text-center sm:px-6">
        <span>{business ? c.toCustomer : c.toBusiness}</span>
        <Link
          href={landingPath(locale, business ? 'customer' : 'merchant_owner')}
          className="inline-flex min-h-11 items-center gap-1 font-semibold text-sky-deep underline underline-offset-4"
        >
          {business ? c.toCustomerLink : c.toBusinessLink}
          <ArrowIcon className="size-4" strokeWidth={2.2} />
        </Link>
      </p>
    </aside>
  );
}
