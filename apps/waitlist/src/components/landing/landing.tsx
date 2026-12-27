'use client';

import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { siteConfig } from '../../../site.config';
import { Button } from '../button';
import { AppPreview } from './app-preview';
import { BagIcon, BoltIcon, MegaphoneIcon, ScooterIcon } from './icons';
import { LandingHeader, SECTION_IDS } from './landing-header';
import { HowEbalangay, LandingFooter, PartnerBanner } from './marketplace-sections';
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
  const [role, setRole] = useState<WaitlistRole>(initialRole);
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [heroGone, setHeroGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const botBox = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const business = role === 'merchant_owner';
  const h = t.landing.hero;

  function switchRole(next: WaitlistRole) {
    setRole(next);
    track('role_switched', { role: next });
    window.history.replaceState(window.history.state, '', landingPath(locale, next));
    document.title = next === 'merchant_owner' ? t.meta.businessTitle : t.meta.customerTitle;
  }

  // First visit's utm_* and ?ref; and "Change number" brings the number back.
  useEffect(() => {
    rememberAttribution(window.location.search);
    track('landing_viewed', { role: initialRole });
    const pending = readPending();
    if (pending?.mode === 'join') setDigits(pending.digits);
    // Once per page load: the role switch counts itself.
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

  function partner() {
    if (!business) switchRole('merchant_owner');
    reserve();
  }

  return (
    <>
      <LandingHeader
        t={t}
        homeHref={landingPath(locale, role)}
        language={language}
        onReserve={reserve}
      />

      <main>
        <section
          id={SECTION_IDS.home}
          aria-labelledby="hero-title"
          className="relative isolate overflow-hidden"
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
            className="absolute inset-0 -z-20 h-full w-full object-cover object-[72%_100%]"
          />
          {/* Keeps text readable over the photo: white behind the words, sky where there are none. */}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-linear-to-b from-white/95 via-white/80 to-white/40 lg:bg-linear-to-r lg:from-white/95 lg:via-white/55 lg:via-40% lg:to-white/0"
          />

          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 pt-8 pb-24 sm:px-6 md:grid-cols-2 md:pt-12 lg:grid-cols-[1.15fr_0.7fr_1fr] lg:items-center lg:gap-8 lg:pt-14 lg:pb-36">
            <div className="rise md:col-span-2 lg:col-span-1">
              <p className="inline-flex items-center gap-2 rounded-full border border-sky-deep/15 bg-sky-pale px-3.5 py-1.5 text-sm font-bold tracking-wide text-sky-deep uppercase">
                <MegaphoneIcon className="size-4.5" strokeWidth={2.2} />
                {h.badge}
              </p>
              <h1
                id="hero-title"
                className="mt-5 text-[2.375rem] leading-[1.05] font-extrabold tracking-tight text-ink sm:text-5xl xl:text-[3.5rem]"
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
              <p className="mt-5 max-w-xl text-[1.125rem] leading-snug text-ink/85 md:text-xl">
                {h.supporting}
              </p>
              <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-3">
                <Benefit icon={<BagIcon className="size-5" />} label={h.benefits.shop} />
                <Benefit icon={<BoltIcon className="size-5" />} label={h.benefits.order} />
                <Benefit icon={<ScooterIcon className="size-5" />} label={h.benefits.delivered} />
              </ul>
            </div>

            <div className="rise-late lg:col-start-3 lg:row-start-1">
              <SignupCard
                t={t}
                role={role}
                onRole={switchRole}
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

            <div className="self-center lg:col-start-2 lg:row-start-1">
              <AppPreview t={t} label={t.preview.label} />
            </div>
          </div>
        </section>

        <HowEbalangay t={t} />
        <PartnerBanner t={t} onPartner={partner} />
        <div id={SECTION_IDS.features}>
          <BuildingSection t={t} business={business} />
        </div>
        <BenefitsSection t={t} business={business} />
        <div id={SECTION_IDS.about}>
          <StorySection t={t} />
        </div>
        <FaqSection t={t} />
      </main>

      <LandingFooter t={t} locale={locale} onReserve={reserve} />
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
          {t.hero.stickyButton}
        </Button>
      </div>
    </>
  );
}

const Benefit = ({ icon, label }: { icon: ReactNode; label: string }) => (
  <li className="flex items-center gap-2.5 font-semibold">
    <span
      aria-hidden
      className="flex size-10 items-center justify-center rounded-full bg-white text-sky-deep shadow-card"
    >
      {icon}
    </span>
    {label}
  </li>
);
