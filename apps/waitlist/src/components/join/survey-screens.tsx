'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import { SURVEY_FIX_FIRST_MAX, type SurveyRole } from '@ebalangay/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../button';

/** "Your account is saved. One more minute?" Start, or skip for now. */
export function SurveyIntro({
  t,
  role,
  busy,
  onStart,
  onSkip,
}: {
  t: WaitlistResources;
  role: SurveyRole;
  busy: boolean;
  onStart: () => void;
  onSkip: () => void;
}) {
  const s = t.survey.intro;
  return (
    <section className="flex flex-col gap-5">
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">{s.heading}</h1>
      <p>{role === 'merchant_owner' ? s.business : s.customer}</p>
      <div className="flex flex-col gap-3">
        <Button full disabled={busy} aria-busy={busy} onClick={onStart}>
          {s.start}
        </Button>
        <Button full variant="secondary" onClick={onSkip}>
          {s.skip}
        </Button>
      </div>
    </section>
  );
}

/** Optional text, the not-pre-ticked research-contact box, and Finish. */
export function SurveyLast({
  t,
  contact: initialContact,
  busy,
  onFinish,
  onBack,
}: {
  t: WaitlistResources;
  /** The person's own earlier choice (from the other question set); never ticked for them. */
  contact: boolean;
  busy: boolean;
  onFinish: (input: { fixFirst: string; contact: boolean }) => void;
  onBack: () => void;
}) {
  const s = t.survey.last;
  const [fixFirst, setFixFirst] = useState('');
  const [contact, setContact] = useState(initialContact);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        onFinish({ fixFirst, contact });
      }}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="fix-first" className="text-[1.5rem] leading-tight font-bold tracking-tight">
          {s.fixFirst}
        </label>
        <p id="fix-first-hint" className="text-ink/75">
          {s.optional}
        </p>
        <textarea
          id="fix-first"
          ref={box}
          name="fixFirst"
          rows={4}
          maxLength={SURVEY_FIX_FIRST_MAX}
          aria-describedby="fix-first-hint"
          value={fixFirst}
          onChange={(e) => setFixFirst(e.target.value)}
          className="rounded-[var(--radius-card)] border border-control px-4 py-3 text-base"
        />
      </div>
      <label className="flex min-h-12 items-start gap-3">
        <input
          type="checkbox"
          name="contact"
          checked={contact}
          onChange={(e) => setContact(e.target.checked)}
          className="mt-1 size-5 shrink-0 accent-sky-deep"
        />
        <span>{s.contact}</span>
      </label>
      <Button type="submit" full disabled={busy} aria-busy={busy}>
        {s.finish}
      </Button>
      <button
        type="button"
        onClick={onBack}
        className="min-h-12 self-start px-1 font-semibold text-sky-deep underline underline-offset-4"
      >
        {t.survey.back}
      </button>
    </form>
  );
}
