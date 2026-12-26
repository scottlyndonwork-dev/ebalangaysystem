'use client';

import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { siteConfig } from '../../../site.config';
import { Button } from '../button';
import { PhoneField } from '../phone-field';
import { PhotoSlot } from '../photo-slot';
import { RoleSwitch } from '../role-switch';
import { SiteFooter } from '../site-footer';
import { SiteHeader } from '../site-header';
import { BusinessPreview, CustomerPreview } from './previews';
import {
  BenefitsSection,
  BuildingSection,
  FaqSection,
  FinalSection,
  HowSection,
  ProblemSection,
  StorySection,
} from './sections';
import { errorMessage } from '@/lib/messages';
import { readPending, rememberAttribution } from '@/lib/pending';
import { toE164 } from '@/lib/phone';
import { joinPath, landingPath, PRIVACY_PATH, TERMS_PATH } from '@/lib/routes';
import { sendCode } from '@/lib/send-code';
import { track } from '@/lib/track';
import { preloadTurnstile } from '@/lib/turnstile';

/**
 * The landing page, both versions. The role lives here so switching changes every section at
 * once, rewrites the URL (/ <-> /negosyo) without a reload and keeps a typed number.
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
  const hero = business ? t.hero.business : t.hero.customer;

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

  return (
    <>
      <SiteHeader
        t={t}
        homeHref={landingPath(locale, role)}
        language={language}
        action={
          <Button
            onClick={reserve}
            // With the language switch on, small screens keep the hero button and the sticky one.
            className={`px-4 leading-tight sm:whitespace-nowrap max-sm:min-h-11 max-sm:max-w-[10rem] max-sm:px-3 max-sm:text-sm ${language ? 'max-sm:hidden' : ''}`}
          >
            {t.header.reserve}
          </Button>
        }
      />

      <main>
        <section className="mx-auto max-w-6xl px-4 pt-1 pb-12 sm:px-6 md:grid md:grid-cols-[1.1fr_1fr] md:items-center md:gap-12 md:pt-10 md:pb-16">
          <div className="flex flex-col gap-3.5 md:gap-5">
            <RoleSwitch
              value={role}
              onChange={switchRole}
              labels={{
                legend: t.role.label,
                customer: t.role.customer,
                business: t.role.business,
              }}
            />
            <p className="text-[0.95rem] font-semibold text-sky-deep">{t.hero.label}</p>
            <h1 className="text-[2.125rem] leading-[1.08] font-bold tracking-tight md:text-5xl">
              {hero.headline}
            </h1>
            <p className="text-[1.0625rem] leading-snug md:text-xl">{hero.supporting}</p>
            <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-3">
              <PhoneField
                digits={digits}
                onDigits={(d) => {
                  setDigits(d);
                  preloadTurnstile();
                  if (error && d.length === 10) setError(null);
                }}
                labels={t.phone}
                error={error}
                inputRef={phoneRef}
              />
              <Button type="submit" full disabled={busy} aria-busy={busy}>
                {hero.button}
              </Button>
              <div ref={botBox} />
              <p className="text-[0.95rem] leading-snug">{hero.under}</p>
              <p className="text-sm leading-snug text-ink/80">
                {t.hero.legalBefore}
                <Link href={TERMS_PATH} className="text-sky-deep underline underline-offset-2">
                  {t.hero.legalTerms}
                </Link>
                {t.hero.legalMiddle}
                <Link href={PRIVACY_PATH} className="text-sky-deep underline underline-offset-2">
                  {t.hero.legalPrivacy}
                </Link>
                {t.hero.legalAfter}
              </p>
            </form>
          </div>
          <div className="relative isolate mt-10 md:mt-0 md:py-10">
            {/* One calm sky shape behind the preview: decoration only. */}
            <div
              aria-hidden
              className="absolute inset-x-6 top-1/2 -z-10 hidden aspect-square -translate-y-1/2 rounded-full bg-sky-pale md:block"
            />
            {business ? <BusinessPreview t={t} /> : <CustomerPreview t={t} />}
            <PhotoSlot slot={business ? 'heroBusiness' : 'heroCustomer'} className="mt-6" />
          </div>
        </section>

        <ProblemSection t={t} business={business} />
        <HowSection t={t} business={business} />
        <BuildingSection t={t} business={business} />
        <BenefitsSection t={t} business={business} />
        <StorySection t={t} />
        <FaqSection t={t} />
        <FinalSection t={t} business={business} onReserve={reserve} />
      </main>

      <SiteFooter t={t} />
      {/* Room for the sticky button so it never covers the footer. */}
      <div aria-hidden className="h-20 md:hidden" />

      <div
        aria-hidden={!heroGone}
        inert={!heroGone}
        className={`fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-200 motion-reduce:transition-none md:hidden ${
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
