'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import Link from 'next/link';
import type { FormEvent, RefObject } from 'react';
import { Button } from '../button';
import { PhoneField } from '../phone-field';
import { RoleSwitch } from '../role-switch';
import { ArrowIcon, BagIcon, CheckCircleIcon, LockIcon, StoreIcon } from './icons';
import { PRIVACY_PATH, TERMS_PATH } from '@/lib/routes';

/**
 * The one sign-up form on the page. Everything it sends goes through the landing page's submit
 * (Turnstile, then the texted code on /join), so the role chosen here is the role registered.
 */
export function SignupCard({
  t,
  role,
  onRole,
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
  onRole: (role: WaitlistRole) => void;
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
    <div className="rounded-[var(--radius-panel)] border border-line bg-white p-5 shadow-lift sm:p-6">
      <RoleSwitch
        value={role}
        onChange={onRole}
        labels={{ legend: t.role.label, customer: t.role.customer, business: t.role.business }}
        icons={{
          customer: <BagIcon className="size-5" />,
          business: <StoreIcon className="size-5" />,
        }}
      />

      {/* Keyed by role so the copy fades in when the switch changes it. */}
      <div key={role} className="fade-swap mt-5 flex gap-4">
        <span
          aria-hidden
          className="hidden size-14 shrink-0 items-center justify-center rounded-full bg-sky-pale text-sky-deep sm:flex"
        >
          {business ? <StoreIcon className="size-7" /> : <BagIcon className="size-7" />}
        </span>
        <div>
          <h2 className="text-[1.375rem] leading-tight font-bold tracking-tight">{copy.title}</h2>
          <p className="mt-1.5 leading-snug text-muted">{copy.body}</p>
          <ul className="mt-3 flex flex-col gap-1.5">
            {[copy.b1, copy.b2, copy.b3].map((b) => (
              <li key={b} className="flex items-center gap-2 font-medium">
                <CheckCircleIcon className="size-5 text-sky-deep" strokeWidth={2} />
                {b}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <form ref={formRef} onSubmit={onSubmit} noValidate className="mt-5 flex flex-col gap-3">
        <PhoneField
          digits={digits}
          onDigits={onDigits}
          labels={t.phone}
          error={error}
          inputRef={phoneRef}
          withIcon
        />
        <Button
          type="submit"
          full
          disabled={busy}
          aria-busy={busy}
          className="gap-2 rounded-xl text-[1.0625rem] shadow-card hover:-translate-y-px"
        >
          {busy ? (
            <>
              <span
                aria-hidden
                className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none"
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
        <p className="flex items-start justify-center gap-1.5 text-center text-[0.9rem] leading-snug">
          <LockIcon className="mt-0.5 size-4 text-sky-deep" strokeWidth={2} />
          <span>
            {c.free} {c.code}
          </span>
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
    </div>
  );
}
