'use client';

import { isApiClientError } from '@ebalangay/api-client/core';
import { fill, waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistMe } from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/messages';
import {
  clearAttribution,
  clearPending,
  readAttribution,
  readPending,
  type PendingCode,
} from '@/lib/pending';
import { landingPath, questionsPath } from '@/lib/routes';
import { Boat } from '../boat';
import { Button } from '../button';
import { FieldError } from '../field-error';
import { CodeStep } from './code-step';
import { DetailsStep } from './details-step';
import { FlowShell } from './flow-shell';
import { JoinedSummary } from './joined-summary';

/** Planks in place after each step; the questions add the rest. */
const PLANKS = { code: 0, details: 2, done: 10 } as const;

type Step =
  | { name: 'loading' }
  | { name: 'code'; pending: PendingCode }
  | { name: 'details'; me: WaitlistMe }
  | { name: 'done'; me: WaitlistMe }
  | { name: 'error'; message: string };

/**
 * /join: the code, then the details. With a session already (came back later, or from
 * /login), it opens where the person left off.
 */
export function JoinFlow({ locale }: { locale: WaitlistLocale }) {
  const t = waitlistStrings(locale);
  const router = useRouter();
  const home = landingPath(locale, 'customer');
  const [step, setStep] = useState<Step>({ name: 'loading' });
  const [welcomeBack, setWelcomeBack] = useState(false);

  async function openAccount() {
    try {
      const me = await api.waitlist.me();
      // Left halfway through the questions: back to the same question.
      if (me.next === 'questions') router.replace(questionsPath(locale));
      else setStep(me.detailsCompleted ? { name: 'done', me } : { name: 'details', me });
    } catch (err) {
      if (isApiClientError(err) && (err.status === 401 || err.status === 403)) {
        router.replace(home);
        return;
      }
      setStep({ name: 'error', message: errorMessage(t, err) });
    }
  }

  useEffect(() => {
    const pending = readPending();
    if (pending) setStep({ name: 'code', pending });
    else void openAccount();
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const placed =
    step.name === 'details' ? PLANKS.details : step.name === 'done' ? PLANKS.done : PLANKS.code;

  return (
    <FlowShell t={t} homeHref={home}>
      {step.name !== 'done' && (
        <Boat
          placed={placed}
          label={fill(t.boat.label, { placed, total: 10 })}
          className="mx-auto mb-6"
        />
      )}
      {welcomeBack && step.name !== 'code' && (
        <p
          role="status"
          className="mb-5 rounded-[var(--radius-card)] bg-sky-pale px-4 py-3 font-semibold"
        >
          {t.join.messages.alreadyRegistered}
        </p>
      )}
      {step.name === 'code' && (
        <CodeStep
          t={t}
          locale={locale}
          pending={step.pending}
          attribution={readAttribution()}
          onChangeNumber={() => router.push(landingPath(locale, step.pending.role))}
          onVerified={(result) => {
            clearPending();
            if (!result.registered) return;
            clearAttribution();
            setWelcomeBack(result.alreadyRegistered);
            void openAccount();
          }}
        />
      )}
      {step.name === 'details' && (
        <DetailsStep t={t} me={step.me} onSaved={() => router.push(questionsPath(locale))} />
      )}
      {step.name === 'done' && <JoinedSummary t={t} me={step.me} />}
      {step.name === 'error' && (
        <div className="flex flex-col gap-4">
          <FieldError id="join-error">{step.message}</FieldError>
          <Button onClick={() => void openAccount()}>{t.join.details.continue}</Button>
        </div>
      )}
    </FlowShell>
  );
}
