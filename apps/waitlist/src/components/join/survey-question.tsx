'use client';

import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import {
  problemPicks,
  toggleSurveyOption,
  type SurveyAnswer,
  type SurveyAnswers,
  type SurveyOrderShown,
  type SurveyQuestion as Question,
  type SurveyRole,
} from '@ebalangay/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../button';

type Copy = { q?: string; note?: string; o?: Record<string, string> };

/** The copy for a question set, by question id. */
export const surveyCopy = (t: WaitlistResources, role: SurveyRole) =>
  (role === 'merchant_owner' ? t.survey.business : t.survey.customer) as unknown as Record<
    string,
    Copy
  >;

/** Option ids in the order this person sees them. */
function optionsOf(q: Question, answers: SurveyAnswers, order: SurveyOrderShown): string[] {
  if (q.kind === 'pick') {
    // Their own picks, in the order the problem question showed them.
    const picks = problemPicks(answers);
    const shown = order[q.from] ?? [];
    return [...picks].sort((a, b) => shown.indexOf(a) - shown.indexOf(b));
  }
  return order[q.id] ?? [...q.options];
}

/** One question per screen. One answer moves on by itself; several need Next. */
export function SurveyQuestion({
  t,
  role,
  question: q,
  answers,
  order,
  position,
  total,
  onAnswer,
  onBack,
}: {
  t: WaitlistResources;
  role: SurveyRole;
  question: Question;
  answers: SurveyAnswers;
  order: SurveyOrderShown;
  position: number;
  total: number;
  onAnswer: (value: SurveyAnswer) => void;
  onBack: () => void;
}) {
  const copy = surveyCopy(t, role);
  const own = copy[q.id] ?? {};
  const labels = (q.kind === 'pick' ? copy[q.from]?.o : own.o) ?? {};
  const options = optionsOf(q, answers, order);
  const saved = answers[q.id];
  const multi = q.kind === 'multi';
  const [picked, setPicked] = useState<string[]>(
    Array.isArray(saved) ? saved : typeof saved === 'string' ? [saved] : [],
  );
  const [leaving, setLeaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Screen readers and keyboards start at the new question.
  useEffect(() => heading.current?.focus(), []);

  const hint = multi
    ? q.max
      ? fill(t.survey.chooseUpTo, { max: q.max })
      : t.survey.chooseAll
    : t.survey.chooseOne;
  const full = multi && q.max !== undefined && picked.filter((p) => p !== 'none').length >= q.max;

  function choose(option: string) {
    if (leaving) return;
    if (multi) {
      setPicked((p) => toggleSurveyOption(q, p, option));
      return;
    }
    // Show the choice for a moment, then move on.
    setPicked([option]);
    setLeaving(true);
    setTimeout(() => onAnswer(option), 180);
  }

  return (
    <section aria-labelledby="question" className="flex flex-col gap-5">
      <p className="text-sm text-ink/75">{fill(t.survey.progress, { n: position, total })}</p>
      <div className="flex flex-col gap-2">
        <h1
          id="question"
          ref={heading}
          tabIndex={-1}
          className="text-[1.5rem] leading-tight font-bold tracking-tight outline-none"
        >
          {own.q}
        </h1>
        <p className="text-ink/75">
          {own.note ? `${own.note} ` : ''}
          {hint}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {options.map((option) => {
          const on = picked.includes(option);
          const disabled = !on && full;
          return (
            <li key={option}>
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => choose(option)}
                className={`flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-left text-base transition-colors disabled:opacity-50 ${
                  on
                    ? 'border-sky-deep bg-sky-pale font-semibold'
                    : 'border-control bg-white hover:bg-sky-pale'
                }`}
              >
                {multi && (
                  <span
                    aria-hidden
                    className={`flex size-5 shrink-0 items-center justify-center rounded border ${
                      on ? 'border-sky-deep bg-sky-deep text-white' : 'border-control'
                    }`}
                  >
                    {on ? '✓' : ''}
                  </span>
                )}
                {labels[option] ?? option}
              </button>
            </li>
          );
        })}
      </ul>
      {multi && (
        <Button full disabled={picked.length === 0} onClick={() => onAnswer(picked)}>
          {t.survey.next}
        </Button>
      )}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-12 px-1 font-semibold text-sky-deep underline underline-offset-4"
        >
          {t.survey.back}
        </button>
        <button
          type="button"
          onClick={() => onAnswer(null)}
          className="min-h-12 px-1 font-semibold text-sky-deep underline underline-offset-4"
        >
          {t.survey.skip}
        </button>
      </div>
    </section>
  );
}
