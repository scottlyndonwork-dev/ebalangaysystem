'use client';

import { isApiClientError } from '@ebalangay/api-client/core';
import { fill, waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistMe, WaitlistNextStep } from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/messages';
import {
  clearAttribution,
  clearPending,
  markWelcomeBack,
  readAttribution,
  readPending,
  type PendingCode,
} from '@/lib/pending';
import { landingPath, mePath, questionsPath } from '@/lib/routes';
import { barangayOf, track } from '@/lib/track';
import { Boat } from '../boat';
import { Button } from '../button';
import { FieldError } from '../field-error';
import { CodeStep } from './code-step';
import { DetailsStep } from './details-step';
import { FlowShell } from './flow-shell';
import { WelcomeBack } from './welcome-back';

/** Planks in place after each step; the questions add the rest. */
const PLANKS = { code: 0, details: 2 } as const;

type Step =
  | { name: 'loading' }
  | { name: 'code'; pending: PendingCode }
  | { name: 'details'; me: WaitlistMe }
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

  /** `next` from the code check wins: joining as a business adds business fields to fill in. */
  async function openAccount(next?: WaitlistNextStep) {
    try {
      const me = await api.waitlist.me();
      if (next === 'details' || me.next === 'details') setStep({ name: 'details', me });
      // Left halfway through the questions: back to the same question.
      else if (me.next === 'questions') router.replace(questionsPath(locale));
      else if (me.detailsCompleted) router.replace(mePath(locale));
      else setStep({ name: 'details', me });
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

  const placed = step.name === 'details' ? PLANKS.details : PLANKS.code;

  return (
    <FlowShell t={t} homeHref={home}>
      <Boat
        placed={placed}
        label={fill(t.boat.label, { placed, total: 10 })}
        size="sm"
        className="mx-auto mb-4"
      />
      {step.name === 'details' && <WelcomeBack t={t} />}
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
            track('code_verified', { role: step.pending.role });
            clearAttribution();
            if (result.alreadyRegistered) markWelcomeBack();
            void openAccount(result.next);
          }}
        />
      )}
      {step.name === 'details' && (
        <DetailsStep
          t={t}
          me={step.me}
          onSaved={(me) => {
            track('details_completed', { role: me.signupRole, barangayCode: barangayOf(me) });
            router.push(questionsPath(locale));
          }}
        />
      )}
      {step.name === 'error' && (
        <div className="flex flex-col gap-4">
          <FieldError id="join-error">{step.message}</FieldError>
          <Button onClick={() => void openAccount()}>{t.join.details.continue}</Button>
        </div>
      )}
    </FlowShell>
  );
}
