import {
  SURVEY_FIX_FIRST,
  SURVEY_NONE,
  SURVEY_PROBLEMS,
  SURVEY_QUESTIONS,
  WAITLIST_EVENTS,
  findBarangay,
  type SurveyAnswer,
  type SurveyAnswers,
  type SurveyRole,
  type WaitlistEventName,
} from '@ebalangay/shared';

/**
 * pnpm waitlist:report: totals only. Reads the anonymous tables (waitlist_events,
 * survey_responses) and never a name, number, email or free text.
 */

export interface EventRow {
  sessionId: string;
  name: string;
  role: string | null;
  source: string | null;
  barangayCode: string | null;
}

/** A completed questionnaire. */
export interface ResponseRow {
  role: SurveyRole;
  barangayCode: string | null;
  outsideButuan: boolean;
  answers: SurveyAnswers;
}

export interface FunnelRow {
  dimension: 'all' | 'role' | 'barangay' | 'source';
  value: string;
  step: WaitlistEventName;
  sessions: number;
}

const NONE_VALUE = '(none)';
const UNKNOWN_BARANGAY = '(not given)';

export const barangayLabel = (code: string | null): string =>
  !code
    ? UNKNOWN_BARANGAY
    : code === 'outside'
      ? 'Outside Butuan'
      : (findBarangay(code)?.name ?? code);

/**
 * Visits (distinct session ids) reaching each step. A visit's barangay is the one it gave in its
 * details, applied to its earlier steps too; visits that never gave one are "(not given)".
 */
export function funnel(events: readonly EventRow[]): FunnelRow[] {
  const barangayOf = new Map<string, string>();
  for (const e of events) if (e.barangayCode) barangayOf.set(e.sessionId, e.barangayCode);

  const sets = new Map<string, Set<string>>();
  const add = (dimension: FunnelRow['dimension'], value: string, step: string, session: string) => {
    const key = `${dimension}\u0000${value}\u0000${step}`;
    let set = sets.get(key);
    if (!set) sets.set(key, (set = new Set()));
    set.add(session);
  };
  for (const e of events) {
    add('all', 'all', e.name, e.sessionId);
    add('role', e.role ?? NONE_VALUE, e.name, e.sessionId);
    add('barangay', barangayLabel(barangayOf.get(e.sessionId) ?? null), e.name, e.sessionId);
    add('source', e.source || NONE_VALUE, e.name, e.sessionId);
  }

  const order = (step: string) => WAITLIST_EVENTS.indexOf(step as WaitlistEventName);
  const dimOrder = ['all', 'role', 'barangay', 'source'];
  return [...sets.entries()]
    .map(([key, set]) => {
      const [dimension, value, step] = key.split('\u0000') as [
        FunnelRow['dimension'],
        string,
        WaitlistEventName,
      ];
      return { dimension, value, step, sessions: set.size };
    })
    .filter((r) => order(r.step) >= 0)
    .sort(
      (a, b) =>
        dimOrder.indexOf(a.dimension) - dimOrder.indexOf(b.dimension) ||
        a.value.localeCompare(b.value) ||
        order(a.step) - order(b.step),
    );
}

export interface AnswerRow {
  role: SurveyRole;
  questionId: string;
  option: string;
  count: number;
  /** Of everyone who completed this questionnaire, follow-ups included. */
  percent: number;
  answered: number;
  completed: number;
}

const picked = (a: SurveyAnswer | undefined): string[] =>
  Array.isArray(a) ? a : typeof a === 'string' ? [a] : [];
const isAnswered = (a: SurveyAnswer | undefined) => picked(a).length > 0;
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 10 : 0);

/** Every question's options as counts and percentages, with how many answered it. */
export function answerTable(role: SurveyRole, responses: readonly ResponseRow[]): AnswerRow[] {
  const mine = responses.filter((r) => r.role === role);
  const completed = mine.length;
  const rows: AnswerRow[] = [];
  const optionsOf = (id: string): readonly string[] => {
    const q = SURVEY_QUESTIONS[role].find((x) => x.id === id);
    if (!q) return [];
    return q.kind === 'pick' ? optionsOf(q.from).filter((o) => o !== SURVEY_NONE) : q.options;
  };
  for (const q of SURVEY_QUESTIONS[role]) {
    const options = optionsOf(q.id);
    const answered = mine.filter((r) => isAnswered(r.answers[q.id])).length;
    for (const option of options) {
      const count = mine.filter((r) => picked(r.answers[q.id]).includes(option)).length;
      rows.push({
        role,
        questionId: q.id,
        option,
        count,
        percent: pct(count, completed),
        answered,
        completed,
      });
    }
  }
  // The free text is never printed; only how many wrote something.
  const wrote = mine.filter((r) => isAnswered(r.answers[SURVEY_FIX_FIRST])).length;
  rows.push({
    role,
    questionId: SURVEY_FIX_FIRST,
    option: '(wrote something)',
    count: wrote,
    percent: pct(wrote, completed),
    answered: wrote,
    completed,
  });
  return rows;
}

export interface CheckRow {
  id: string;
  label: string;
  role: SurveyRole;
  /** Percent of completed questionnaires from Butuan. */
  result: number;
  passMark: number;
  completed: number;
  minimum: number;
  status: 'pass' | 'below' | 'not enough answers yet';
}

/** Completed questionnaires from Butuan each check needs before it means anything. */
export const CHECK_MINIMUM: Record<SurveyRole, number> = { merchant_owner: 50, customer: 150 };

const realProblems = (a: SurveyAnswers) =>
  picked(a[SURVEY_PROBLEMS]).filter((o) => o !== SURVEY_NONE).length;

const CHECKS: readonly {
  id: string;
  label: string;
  role: SurveyRole;
  passMark: number;
  test: (a: SurveyAnswers) => boolean;
}[] = [
  {
    id: 'business_two_problems',
    label: 'Businesses with 2 or more problems in 30 days',
    role: 'merchant_owner',
    passMark: 60,
    test: (a) => realProblems(a) >= 2,
  },
  {
    id: 'business_lost_500',
    label: 'Businesses that lost ₱500 or more last month',
    role: 'merchant_owner',
    passMark: 40,
    test: (a) => ['from_500', 'from_2001', 'over_5000'].includes(String(a.cost)),
  },
  {
    id: 'business_paying_app',
    label: 'Businesses already paying for an app',
    role: 'merchant_owner',
    passMark: 20,
    test: (a) => ['up_to_199', 'from_200', 'from_600'].includes(String(a.appSpend)),
  },
  {
    id: 'business_supplier_hours',
    label: 'Businesses that lost hours going to a supplier',
    role: 'merchant_owner',
    passMark: 30,
    test: (a) => picked(a[SURVEY_PROBLEMS]).includes('supplier_hours'),
  },
  {
    id: 'customer_three_orders',
    label: 'Customers who ordered 3 or more times in 30 days',
    role: 'customer',
    passMark: 40,
    test: (a) => ['three_five', 'six_plus'].includes(String(a.orders30)),
  },
  {
    id: 'customer_any_problem',
    label: 'Customers with at least one problem',
    role: 'customer',
    passMark: 60,
    test: (a) => realProblems(a) >= 1,
  },
];

/**
 * The go/no-go checks, over completed questionnaires from Butuan barangays. Everyone who
 * completed counts in the total, including those who skipped a follow-up for having no problem.
 */
export function checks(responses: readonly ResponseRow[]): CheckRow[] {
  const butuan = responses.filter((r) => r.barangayCode && !r.outsideButuan);
  return CHECKS.map((c) => {
    const mine = butuan.filter((r) => r.role === c.role);
    const result = pct(mine.filter((r) => c.test(r.answers)).length, mine.length);
    const minimum = CHECK_MINIMUM[c.role];
    return {
      id: c.id,
      label: c.label,
      role: c.role,
      result,
      passMark: c.passMark,
      completed: mine.length,
      minimum,
      status:
        mine.length < minimum ? 'not enough answers yet' : result >= c.passMark ? 'pass' : 'below',
    };
  });
}

const cell = (v: string | number) => {
  const s = String(v);
  // Quote anything a spreadsheet could misread; a leading = + - @ is neutralised against formulas.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const line = (values: (string | number)[]) => values.map(cell).join(',');

/** One CSV with three sections, each with its own header row. */
export function toCsv(f: FunnelRow[], answers: AnswerRow[], c: CheckRow[]): string {
  return [
    line(['section', 'dimension', 'value', 'step', 'visits']),
    ...f.map((r) => line(['funnel', r.dimension, r.value, r.step, r.sessions])),
    '',
    line(['section', 'role', 'question', 'option', 'count', 'percent', 'answered', 'completed']),
    ...answers.map((r) =>
      line([
        'answers',
        r.role,
        r.questionId,
        r.option,
        r.count,
        r.percent,
        r.answered,
        r.completed,
      ]),
    ),
    '',
    line([
      'section',
      'check',
      'role',
      'result_percent',
      'pass_mark',
      'completed',
      'minimum',
      'status',
    ]),
    ...c.map((r) =>
      line(['checks', r.label, r.role, r.result, r.passMark, r.completed, r.minimum, r.status]),
    ),
    '',
  ].join('\n');
}
