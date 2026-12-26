'use client';

import { isApiClientError } from '@ebalangay/api-client/core';
import { fill, waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import {
  adjacentQuestion,
  applySurveyAnswer,
  askedQuestions,
  resumeQuestion,
  surveyQuestion,
  type SurveyAnswer,
  type SurveyAnswers,
  type SurveyOrderShown,
  type SurveyRole,
  type WaitlistMe,
} from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PLANK_COUNT } from '@/lib/boat';
import { errorMessage, isOffline } from '@/lib/messages';
import { joinPath, landingPath, mePath } from '@/lib/routes';
import { enqueueAnswer, flushAnswers, hasQueuedAnswers } from '@/lib/survey-queue';
import { barangayOf, track } from '@/lib/track';
import { Boat } from '../boat';
import { Button } from '../button';
import { FieldError } from '../field-error';
import { FlowShell } from './flow-shell';
import { WelcomeBack } from './welcome-back';
import { SurveyQuestion } from './survey-question';
import { SurveyIntro, SurveyLast } from './survey-screens';

/** Planks already in place after the code and details; the last one is for Finish. */
const PLANKS_BEFORE = 2;

type View =
  | { name: 'loading' }
  | { name: 'intro' }
  | { name: 'question'; id: string }
  | { name: 'last' }
  | { name: 'error'; message: string };

/** The first set not finished yet; someone with both roles answers the business set first. */
const firstRole = (me: WaitlistMe): SurveyRole | null => {
  const open = (role: SurveyRole) =>
    me.surveys.some((s) => s.role === role && s.state !== 'completed');
  return open('merchant_owner') ? 'merchant_owner' : open('customer') ? 'customer' : null;
};

/**
 * /join/questions. Every answer is kept in this browser and sent as it is given; back keeps
 * answers, and coming back resumes at the same question.
 */
export function SurveyFlow({ locale }: { locale: WaitlistLocale }) {
  const t = waitlistStrings(locale);
  const router = useRouter();
  const home = landingPath(locale, 'customer');
  const [view, setView] = useState<View>({ name: 'loading' });
  const [me, setMe] = useState<WaitlistMe | null>(null);
  const [role, setRole] = useState<SurveyRole>('customer');
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [order, setOrder] = useState<SurveyOrderShown>({});
  const [contact, setContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fail = useCallback(
    (err: unknown) => {
      if (isApiClientError(err) && (err.status === 401 || err.status === 403)) {
        router.replace(home);
        return;
      }
      setView({ name: 'error', message: errorMessage(t, err) });
    },
    [home, router, t],
  );

  const flush = useCallback(async () => {
    const result = await flushAnswers();
    setOffline(result === 'offline');
    setNotice(result === 'failed' ? t.join.messages.serverError : null);
    return result;
  }, [t]);

  async function open(nextRole?: SurveyRole) {
    setView({ name: 'loading' });
    try {
      await flush();
      const person = await api.waitlist.me();
      if (person.next === 'details') {
        router.replace(joinPath(locale));
        return;
      }
      const r = nextRole ?? firstRole(person);
      if (!r) {
        router.replace(mePath(locale));
        return;
      }
      const s = await api.waitlist.survey(r);
      setMe(person);
      setRole(r);
      setAnswers(s.answers as SurveyAnswers);
      setOrder(s.orderShown);
      setContact(s.contact);
      if (s.completed) router.replace(mePath(locale));
      else if (!s.started) setView({ name: 'intro' });
      else {
        const at = resumeQuestion(r, s.answers as SurveyAnswers);
        setView(at === 'last' ? { name: 'last' } : { name: 'question', id: at });
      }
    } catch (err) {
      fail(err);
    }
  }

  /** Finished or skipped: the account page, which offers any set still open. */
  const done = () => router.replace(mePath(locale));
  const skip = () => {
    track('survey_skipped', { role, barangayCode: barangayOf(me) });
    done();
  };

  useEffect(() => {
    void open();
    // Send what is waiting as soon as the connection is back.
    const back = () => void flush();
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setBusy(true);
    try {
      const s = await api.waitlist.startSurvey(role);
      track('survey_started', { role, barangayCode: barangayOf(me) });
      setAnswers(s.answers as SurveyAnswers);
      setOrder(s.orderShown);
      const at = resumeQuestion(role, s.answers as SurveyAnswers);
      setView(at === 'last' ? { name: 'last' } : { name: 'question', id: at });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  function answer(id: string, value: SurveyAnswer) {
    const next = applySurveyAnswer(role, answers, id, value);
    setAnswers(next);
    enqueueAnswer({ role, questionId: id, value });
    track('question_answered', { role, questionId: id, barangayCode: barangayOf(me) });
    void flush();
    const to = adjacentQuestion(role, next, id, 1);
    setView(to === 'last' || to === null ? { name: 'last' } : { name: 'question', id: to });
  }

  function back(from: string | 'last') {
    const all = askedQuestions(role, answers);
    const prev = from === 'last' ? all.at(-1)?.id : adjacentQuestion(role, answers, from, -1);
    setView(prev ? { name: 'question', id: prev } : { name: 'intro' });
  }

  async function finish(input: { fixFirst: string; contact: boolean }) {
    setBusy(true);
    try {
      // Every answer must be in before the response is closed.
      const sent = hasQueuedAnswers() ? await flush() : 'saved';
      if (sent === 'offline') return;
      if (sent === 'failed') {
        setNotice(t.join.messages.serverError);
        return;
      }
      await api.waitlist.finishSurvey(role, input);
      track('survey_completed', { role, barangayCode: barangayOf(me) });
      done();
    } catch (err) {
      if (isOffline(err)) setOffline(true);
      else fail(err);
    } finally {
      setBusy(false);
    }
  }

  const asked = askedQuestions(role, answers);
  const position =
    view.name === 'question' ? asked.findIndex((q) => q.id === view.id) + 1 : asked.length;
  const placed =
    view.name === 'last'
      ? PLANK_COUNT - 1
      : view.name === 'question'
        ? PLANKS_BEFORE +
          Math.round(
            ((position - 1) / Math.max(1, asked.length)) * (PLANK_COUNT - 1 - PLANKS_BEFORE),
          )
        : PLANKS_BEFORE;
  const question = view.name === 'question' ? surveyQuestion(role, view.id) : undefined;

  return (
    <FlowShell t={t} homeHref={home}>
      <Boat
        placed={placed}
        label={fill(t.boat.label, { placed, total: PLANK_COUNT })}
        size="sm"
        className="mx-auto mb-4"
      />
      <WelcomeBack t={t} />
      {(offline || notice) && view.name !== 'error' && (
        <p
          role="status"
          className="mb-5 rounded-[var(--radius-card)] bg-sky-pale px-4 py-3 font-semibold"
        >
          {offline ? t.join.messages.offline : notice}
        </p>
      )}
      {view.name === 'intro' && (
        <SurveyIntro t={t} role={role} busy={busy} onStart={() => void start()} onSkip={skip} />
      )}
      {view.name === 'question' && question && (
        <SurveyQuestion
          key={`${role}:${question.id}`}
          t={t}
          role={role}
          question={question}
          answers={answers}
          order={order}
          position={position}
          total={asked.length}
          onAnswer={(value) => answer(question.id, value)}
          onBack={() => back(question.id)}
        />
      )}
      {view.name === 'last' && (
        <SurveyLast
          key={role}
          t={t}
          contact={contact}
          busy={busy}
          onFinish={(input) => void finish(input)}
          onBack={() => back('last')}
        />
      )}
      {view.name === 'error' && (
        <div className="flex flex-col gap-4">
          <FieldError id="survey-error">{view.message}</FieldError>
          <Button onClick={() => void open(me ? role : undefined)}>
            {t.join.details.continue}
          </Button>
        </div>
      )}
    </FlowShell>
  );
}
