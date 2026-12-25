'use client';

import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/messages';
import { clearPending, readPending, type PendingCode } from '@/lib/pending';
import { toE164 } from '@/lib/phone';
import { landingPath } from '@/lib/routes';
import { sendCode } from '@/lib/send-code';
import { Button } from '../button';
import { PhoneField } from '../phone-field';
import { CodeStep } from './code-step';
import { FlowShell } from './flow-shell';

/** /login: number and code for someone already on the list, then on to their account. */
export function LoginFlow({ locale, joinHref }: { locale: WaitlistLocale; joinHref: string }) {
  const t = waitlistStrings(locale);
  const router = useRouter();
  const home = landingPath(locale, 'customer');
  const [pending, setPending] = useState<PendingCode | null>(null);
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notOnList, setNotOnList] = useState(false);
  const [busy, setBusy] = useState(false);
  const botBox = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  // A code already on its way to this number (page reloaded): go straight to the code.
  useEffect(() => {
    const p = readPending();
    if (p?.mode === 'login') {
      setPending(p);
      setDigits(p.digits);
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!toE164(digits)) {
      setError(t.join.messages.numberShort);
      phoneRef.current?.focus();
      return;
    }
    if (!botBox.current) return;
    setBusy(true);
    setError(null);
    setNotOnList(false);
    try {
      await sendCode({ digits, role: 'customer', locale, mode: 'login', botBox: botBox.current });
      setPending(readPending());
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FlowShell t={t} homeHref={home}>
      {pending ? (
        <CodeStep
          t={t}
          locale={locale}
          pending={pending}
          onChangeNumber={() => {
            clearPending();
            setPending(null);
          }}
          onVerified={(result) => {
            clearPending();
            if (result.registered) router.push(joinHref);
            else {
              setPending(null);
              setNotOnList(true);
            }
          }}
        />
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
            {t.login.heading}
          </h1>
          {notOnList && (
            <p role="status" className="rounded-[var(--radius-card)] bg-sky-pale px-4 py-3">
              <span className="font-semibold">{t.login.notRegistered}</span>{' '}
              <Link
                href={home}
                className="font-semibold text-sky-deep underline underline-offset-4"
              >
                {t.header.reserve}
              </Link>
            </p>
          )}
          <PhoneField
            digits={digits}
            onDigits={setDigits}
            labels={t.phone}
            error={error}
            inputRef={phoneRef}
          />
          <Button type="submit" full disabled={busy} aria-busy={busy}>
            {t.login.button}
          </Button>
          <div ref={botBox} />
        </form>
      )}
    </FlowShell>
  );
}
