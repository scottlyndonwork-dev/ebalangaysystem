'use client';

import type { WaitlistAttribution, WaitlistVerifyResponse } from '@ebalangay/shared';
import { fill, type WaitlistLocale, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/messages';
import type { PendingCode } from '@/lib/pending';
import { maskPhone, toE164 } from '@/lib/phone';
import { sendCode } from '@/lib/send-code';
import { Button } from '../button';
import { FieldError } from '../field-error';

/**
 * "Enter the code we sent to …". One field, filled by the phone's code suggestion when it
 * offers one, sent on the sixth digit. A new code can be asked for after the wait.
 */
export function CodeStep({
  t,
  locale,
  pending,
  attribution,
  onVerified,
  onChangeNumber,
}: {
  t: WaitlistResources;
  locale: WaitlistLocale;
  pending: PendingCode;
  attribution?: WaitlistAttribution;
  onVerified: (result: WaitlistVerifyResponse) => void;
  onChangeNumber: () => void;
}) {
  const c = t.join.code;
  const id = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(pending.resendAt);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const botBox = useRef<HTMLDivElement>(null);
  const phone = toE164(pending.digits) ?? '';

  useEffect(() => {
    inputRef.current?.focus();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  async function verify(value: string) {
    if (busy || value.length !== 6) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.waitlist.verify({
        phone,
        code: value,
        mode: pending.mode,
        role: pending.role,
        locale,
        attribution,
      });
      onVerified(result);
    } catch (err) {
      setError(errorMessage(t, err));
      setCode('');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (wait > 0 || busy || !botBox.current) return;
    setBusy(true);
    setError(null);
    try {
      await sendCode({ ...pending, locale, botBox: botBox.current });
      setResendAt(Date.now() + 60_000);
      setNotice(c.sent);
      setCode('');
      inputRef.current?.focus();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
        {fill(c.heading, { phone: maskPhone(phone) })}
      </h1>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-[0.95rem] font-semibold">
          {c.label}
        </label>
        <input
          ref={inputRef}
          id={id}
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          readOnly={busy}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCode(next);
            if (next.length === 6) void verify(next);
          }}
          className={`min-h-14 w-full rounded-[var(--radius-card)] border bg-white px-4 text-center text-2xl font-semibold tracking-[0.5em] outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-deep ${
            error ? 'border-2 border-ink' : 'border-control'
          }`}
        />
        <FieldError id={`${id}-error`}>{error}</FieldError>
        <p role="status" className="mt-2 text-[0.95rem]">
          {busy ? c.checking : notice}
        </p>
      </div>
      <Button type="submit" full disabled={busy || code.length !== 6}>
        {t.join.details.continue}
      </Button>
      <div ref={botBox} />
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <button
          type="button"
          onClick={onChangeNumber}
          className="inline-flex min-h-12 items-center font-semibold text-sky-deep underline underline-offset-4"
        >
          {c.changeNumber}
        </button>
        <button
          type="button"
          onClick={() => void resend()}
          disabled={wait > 0 || busy}
          className="inline-flex min-h-12 items-center font-semibold text-sky-deep underline underline-offset-4 disabled:text-ink/60 disabled:no-underline"
        >
          {wait > 0 ? fill(c.resendIn, { seconds: wait }) : c.resend}
        </button>
      </div>
    </form>
  );
}
