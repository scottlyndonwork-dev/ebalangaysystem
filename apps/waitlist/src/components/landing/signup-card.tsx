'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import Image from 'next/image';
import Link from 'next/link';
import type { FormEvent, RefObject } from 'react';
import { Button } from '../button';
import { PhoneField } from '../phone-field';
import mark from '../../../public/brand/logo-mark.png';
import { ArrowIcon, BagIcon, CheckCircleIcon, LockIcon, MegaphoneIcon, StoreIcon } from './icons';
import { PRIVACY_PATH, TERMS_PATH } from '@/lib/routes';

/**
 * The one sign-up form on the page. Each waitlist page signs up one role (the customer page as a
 * customer, /negosyo as a business); the send goes through the landing page's submit.
 */
export function SignupCard({
  t,
  role,
  digits,
  onDigits,
  error,
  busy,
  onSubmit,
  formRef,
  phoneRef,
  botBox,
}: {
  t: WaitlistResources;
  role: WaitlistRole;
  digits: string;
  onDigits: (digits: string) => void;
  error: string | null;
  busy: boolean;
  onSubmit: (e: FormEvent) => void;
  formRef: RefObject<HTMLFormElement | null>;
  phoneRef: RefObject<HTMLInputElement | null>;
  botBox: RefObject<HTMLDivElement | null>;
}) {
  const c = t.landing.card;
  const business = role === 'merchant_owner';
  const copy = business ? c.business : c.customer;
  return (
    // Phones: no outer panel, so it reads like an app screen. Larger screens: one white card.
    <div className="md:rounded-[var(--radius-panel)] md:border md:border-line md:bg-white md:p-6 md:shadow-lift">
      <div className="flex gap-3.5 max-md:rounded-[var(--radius-panel)] max-md:border max-md:border-line max-md:bg-white max-md:p-4 max-md:shadow-card">
        <span
          aria-hidden
          className="flex size-16 shrink-0 items-center justify-center self-start rounded-full bg-sky-pale text-sky md:size-14"
        >
          <Image src={mark} alt="" className="h-11 w-auto md:hidden" />
          <span className="max-md:hidden">
            {business ? <StoreIcon className="size-7" /> : <BagIcon className="size-7" />}
          </span>
        </span>
        <div className="min-w-0">
          <h2 className="text-[1.3rem] leading-tight font-bold tracking-tight md:text-[1.375rem]">
            {copy.title}
          </h2>
          <p className="mt-1.5 leading-snug text-muted max-md:border-b max-md:border-line max-md:pb-2.5 max-md:text-[0.95rem]">
            {copy.body}
          </p>
          <ul className="mt-3 flex flex-col gap-1.5 max-md:mt-2.5 max-md:gap-1 max-md:text-[0.95rem]">
            {[copy.b1, copy.b2, copy.b3].map((b) => (
              <li key={b} className="flex items-center gap-2 font-medium">
                <CheckCircleIcon className="size-5 text-sky" strokeWidth={2} />
                {b}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={onSubmit}
        noValidate
        className="mt-4 flex flex-col gap-3 md:mt-5"
      >
        <PhoneField
          digits={digits}
          onDigits={onDigits}
          labels={t.phone}
          error={error}
          inputRef={phoneRef}
          withIcon
          compactLabel
        />
        <Button
          type="submit"
          full
          disabled={busy}
          aria-busy={busy}
          className="gap-2 rounded-xl text-[1.0625rem] shadow-card hover:-translate-y-px max-md:min-h-14 max-md:rounded-full max-md:text-lg"
        >
          {busy ? (
            <>
              <span
                aria-hidden
                className="size-4 animate-spin rounded-full border-2 border-ink/30 border-t-ink motion-reduce:animate-none"
              />
              {c.sending}
            </>
          ) : (
            <>
              {c.button}
              <ArrowIcon className="size-5" strokeWidth={2.2} />
            </>
          )}
        </Button>
        <div ref={botBox} />
        <p className="text-center text-[0.9rem] leading-snug">
          <LockIcon className="mr-1.5 inline size-4 align-[-2px] text-sky" strokeWidth={2} />
          {c.free} {c.code}
        </p>
        <p className="text-center text-[0.8rem] leading-snug text-muted">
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

      {/* Phones only: the launch note under the form, as in the app. */}
      <div className="mt-5 flex items-center gap-4 rounded-[var(--radius-panel)] border border-sky/25 bg-sky-pale px-4 py-3.5 md:hidden">
        <MegaphoneIcon className="size-9 text-sky" strokeWidth={1.6} />
        <span aria-hidden className="h-10 w-px bg-sky/40" />
        <p className="leading-snug">
          <span className="block font-bold text-deep">{t.landing.first.title}</span>
          <span className="block text-[0.95rem]">{t.landing.first.body}</span>
        </p>
      </div>
    </div>
  );
}
