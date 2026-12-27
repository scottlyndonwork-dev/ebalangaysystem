'use client';

import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { siteConfig } from '../../../site.config';
import { Button } from '../button';
import { AppPreview, SellerPreview } from './app-preview';
import { BagIcon, BoltIcon, BoxIcon, MegaphoneIcon, ReceiptIcon, ScooterIcon } from './icons';
import { LandingHeader, SECTION_IDS } from './landing-header';
import { CrossLink, HowEbalangay, LandingFooter, PartnerBanner } from './marketplace-sections';
import { SignupCard } from './signup-card';
import { BenefitsSection, BuildingSection, FaqSection, StorySection } from './sections';
import { errorMessage } from '@/lib/messages';
import { readPending, rememberAttribution } from '@/lib/pending';
import { toE164 } from '@/lib/phone';
import { joinPath, landingPath } from '@/lib/routes';
import { sendCode } from '@/lib/send-code';
import { track } from '@/lib/track';
import { preloadTurnstile } from '@/lib/turnstile';

/**
 * The landing page, both versions. The role lives here so the sign-up card, the URL
 * (/ <-> /negosyo) and the role registered all change together, and a typed number is kept.
 */
export function Landing({
  locale,
  initialRole,
}: {
  locale: WaitlistLocale;
  initialRole: WaitlistRole;
}) {
  const t = waitlistStrings(locale);
  // Each page is its own waitlist: / signs up customers, /negosyo signs up businesses.
  const role: WaitlistRole = initialRole;
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [heroGone, setHeroGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const botBox = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const business = role === 'merchant_owner';
  const h = business ? t.landing.heroBusiness : t.landing.hero;
  const otherHref = landingPath(locale, business ? 'customer' : 'merchant_owner');

  // First visit's utm_* and ?ref; and "Change number" brings the number back.
  useEffect(() => {
    rememberAttribution(window.location.search);
    track('landing_viewed', { role: initialRole });
    const pending = readPending();
    if (pending?.mode === 'join') setDigits(pending.digits);
    // Once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The sticky button shows once the form has scrolled up out of view.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry) setHeroGone(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    io.observe(form);
    return () => io.disconnect();
  }, []);

  function reserve() {
    const input = phoneRef.current;
    if (!input) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    input.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    input.focus({ preventScroll: true });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!toE164(digits)) {
      setError(t.join.messages.numberShort);
      phoneRef.current?.focus();
      return;
    }
    if (!botBox.current) return;
    track('number_submitted', { role });
    setError(null);
    setBusy(true);
    try {
      await sendCode({ digits, role, locale, mode: 'join', botBox: botBox.current });
      router.push(joinPath(locale));
    } catch (err) {
      setError(errorMessage(t, err));
      setBusy(false);
    }
  }

  const language = siteConfig.bisayaEnabled
    ? {
        current: locale,
        hrefs: { en: landingPath('en', role), ceb: landingPath('ceb', role) },
      }
    : undefined;

  return (
    <>
      <LandingHeader
        t={t}
        homeHref={landingPath(locale, role)}
        language={language}
        onReserve={reserve}
        other={{
          href: otherHref,
          label: business ? t.landing.nav.customers : t.landing.nav.business,
        }}
      />

      <main>
        <section
          id={SECTION_IDS.home}
          aria-labelledby="hero-title"
          className="relative isolate overflow-hidden max-md:-mt-16 max-md:bg-mist"
        >
          {/* Butuan sky and bridge; its painted wave closes the hero. Decoration only. */}
          <img
            src="/brand/hero-bg-1672.webp"
            srcSet="/brand/hero-bg-768.webp 768w, /brand/hero-bg-1200.webp 1200w, /brand/hero-bg-1672.webp 1672w"
            sizes="100vw"
            width={1672}
            height={941}
            alt=""
            fetchPriority="high"
            decoding="async"
            className="absolute inset-x-0 top-0 -z-20 h-[24rem] w-full object-cover object-[82%_100%] md:inset-0 md:h-full md:object-[72%_100%]"
          />
          {/* Keeps text readable over the photo: white behind the words, sky where there are none. */}
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 -z-10 h-[24rem] bg-linear-to-r from-white/95 via-white/75 via-55% to-white/0 md:inset-0 md:h-full md:bg-linear-to-b md:from-white/95 md:via-white/80 md:to-white/40 lg:bg-linear-to-r lg:from-white/95 lg:via-white/55 lg:via-40% lg:to-white/0"
          />

          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 pt-20 pb-6 sm:px-6 md:gap-8 md:pb-24 md:grid-cols-2 md:pt-12 lg:grid-cols-[1.15fr_0.7fr_1fr] lg:items-center lg:gap-8 lg:pt-14 lg:pb-36">
            <div className="rise md:col-span-2 lg:col-span-1">
              <p className="inline-flex items-center gap-2 rounded-full border border-sky-deep/15 bg-sky-pale px-3.5 py-1.5 text-sm font-bold tracking-wide text-sky-deep uppercase">
                <MegaphoneIcon className="size-4.5" strokeWidth={2.2} />
                {t.landing.hero.badge}
              </p>
              <h1
                id="hero-title"
                className="mt-5 text-[2.25rem] leading-[1.05] font-extrabold tracking-tight text-ink max-md:max-w-[17.5rem] sm:text-5xl xl:text-[3.5rem]"
              >
                {h.headlineBefore}
                <span className="relative inline-block text-sky-deep">
                  {h.headlineHighlight}
                  <svg
                    aria-hidden
                    viewBox="0 0 200 12"
                    preserveAspectRatio="none"
                    className="absolute -bottom-1.5 left-0 h-2.5 w-full text-accent"
                  >
                    <path
                      d="M3 9C60 2 140 1 197 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                {h.headlineAfter}
              </h1>
              <p className="mt-3.5 max-w-[15rem] text-[0.95rem] leading-snug font-medium md:hidden">
                {h.supportingShort}
              </p>
              <p className="mt-5 max-w-xl text-[1.125rem] leading-snug text-ink/85 max-md:hidden md:text-xl">
                {h.supporting}
              </p>
              <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-3 max-md:hidden">
                {business ? (
                  <>
                    <Benefit
                      icon={<BagIcon className="size-5" />}
                      label={t.landing.heroBusiness.benefits.sell}
                    />
                    <Benefit
                      icon={<BoxIcon className="size-5" />}
                      label={t.landing.heroBusiness.benefits.stock}
                    />
                    <Benefit
                      icon={<ReceiptIcon className="size-5" />}
                      label={t.landing.heroBusiness.benefits.utang}
                    />
                  </>
                ) : (
                  <>
                    <Benefit
                      icon={<BagIcon className="size-5" />}
                      label={t.landing.hero.benefits.shop}
                    />
                    <Benefit
                      icon={<BoltIcon className="size-5" />}
                      label={t.landing.hero.benefits.order}
                    />
                    <Benefit
                      icon={<ScooterIcon className="size-5" />}
                      label={t.landing.hero.benefits.delivered}
                    />
                  </>
                )}
              </ul>
            </div>

            <div className="rise-late lg:col-start-3 lg:row-start-1">
              <SignupCard
                t={t}
                role={role}
                digits={digits}
                onDigits={(d) => {
                  setDigits(d);
                  preloadTurnstile();
                  if (error && d.length === 10) setError(null);
                }}
                error={error}
                busy={busy}
                onSubmit={submit}
                formRef={formRef}
                phoneRef={phoneRef}
                botBox={botBox}
              />
            </div>

            <div className="self-center max-md:hidden lg:col-start-2 lg:row-start-1">
              {business ? (
                <SellerPreview t={t} label={t.preview.label} />
              ) : (
                <AppPreview t={t} label={t.preview.label} />
              )}
            </div>
          </div>
          <MobileSkyline />
        </section>

        <HowEbalangay t={t} business={business} />
        {business && <PartnerBanner t={t} onPartner={reserve} />}
        <div id={SECTION_IDS.features}>
          <BuildingSection t={t} business={business} />
        </div>
        <BenefitsSection t={t} business={business} />
        <div id={SECTION_IDS.about}>
          <StorySection t={t} />
        </div>
        <FaqSection t={t} business={business} />
      </main>

      <CrossLink t={t} locale={locale} business={business} />

      <LandingFooter t={t} locale={locale} business={business} onReserve={reserve} />
      {/* Room for the sticky button so it never covers the footer. */}
      <div aria-hidden className="h-20 bg-mist md:hidden" />

      <div
        aria-hidden={!heroGone}
        inert={!heroGone}
        className={`fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lift transition-transform duration-200 motion-reduce:transition-none md:hidden ${
          heroGone ? 'visible translate-y-0' : 'invisible translate-y-full'
        }`}
      >
        <Button full onClick={reserve}>
          {business ? t.hero.business.button : t.hero.stickyButton}
        </Button>
      </div>
    </>
  );
}

const Benefit = ({ icon, label }: { icon: ReactNode; label: string }) => (
  <li className="flex items-center gap-2.5 font-semibold">
    <span
      aria-hidden
      className="flex size-10 items-center justify-center rounded-full bg-white text-sky shadow-card"
    >
      {icon}
    </span>
    {label}
  </li>
);

/** Phones only: blue waves and a light Butuan river skyline closing the first screen. */
const MobileSkyline = () => (
  <svg
    aria-hidden
    viewBox="0 0 390 110"
    preserveAspectRatio="none"
    className="block h-28 w-full md:hidden"
  >
    <g fill="var(--color-sky)" opacity="0.3">
      <path d="M262 70V18M278 70V18M262 36h16" stroke="var(--color-sky)" strokeWidth="4" />
      <path
        d="M262 22l-40 46M262 30l-28 38M278 22l40 46M278 30l28 38"
        stroke="var(--color-sky)"
        strokeWidth="1.5"
        fill="none"
      />
      <path d="M330 72c0-10 8-16 14-16s10 4 12 10c4-4 12-2 14 4 4-2 12 0 14 6v4h-54z" />
      <path d="M296 70h-12v-18l6-10 6 10z" />
    </g>
    <path d="M0 62c70-20 130 8 200-4s130-26 190-12v64H0z" fill="var(--color-sky-pale)" />
    <path d="M0 80c80-22 150 10 220-2s120-18 170-8v40H0z" fill="var(--color-sky)" opacity="0.55" />
    <path
      d="M0 96c90-16 160 8 230 0s110-12 160-4v18H0z"
      fill="var(--color-sky-deep)"
      opacity="0.7"
    />
  </svg>
);
