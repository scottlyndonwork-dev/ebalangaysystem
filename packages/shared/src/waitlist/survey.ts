import { z } from 'zod';

/**
 * The waitlist questionnaire as versioned data. Screens, validation and reports all read these
 * definitions; question and option ids match the copy keys in @ebalangay/i18n/waitlist.
 * Changing a question or its options means a new SURVEY_VERSION (stored on every response).
 */
export const SURVEY_VERSION = 1;

export const SURVEY_NONE = 'none';
/** The shuffled "what went wrong" question; "most" and its follow-up depend on it. */
export const SURVEY_PROBLEMS = 'problems';
/** "Which one bothered you / costs you the most?": one of the person's own problem picks. */
export const SURVEY_WORST = 'worst';
/** Free text on the last screen, kept with the answers. */
export const SURVEY_FIX_FIRST = 'fixFirst';
export const SURVEY_FIX_FIRST_MAX = 1000;

export const SURVEY_ROLES = ['customer', 'merchant_owner'] as const;
export type SurveyRole = (typeof SURVEY_ROLES)[number];

export type SurveyQuestion =
  | {
      id: string;
      kind: 'single';
      options: readonly string[];
      /** Asked only when the problem question has at least one real pick. */
      afterProblems?: true;
    }
  | {
      id: string;
      kind: 'multi';
      options: readonly string[];
      max?: number;
      /** Shown in a random order per person, "None of these" last. */
      shuffle?: true;
    }
  /** One of the picks given to another question. */
  | { id: string; kind: 'pick'; from: string };

const customer: readonly SurveyQuestion[] = [
  { id: 'orders30', kind: 'single', options: ['none', 'one_two', 'three_five', 'six_plus'] },
  {
    id: 'lastOrder',
    kind: 'single',
    options: [
      'facebook',
      'call_text',
      'grab',
      'foodpanda',
      'maxim',
      'marketplace',
      'havent',
      'other',
    ],
  },
  {
    id: SURVEY_PROBLEMS,
    kind: 'multi',
    shuffle: true,
    options: [
      'availability',
      'late_reply',
      'delivery_fee',
      'late_wrong',
      'scam',
      'payment',
      'not_found',
      SURVEY_NONE,
    ],
  },
  { id: SURVEY_WORST, kind: 'pick', from: SURVEY_PROBLEMS },
  {
    id: 'action',
    kind: 'single',
    afterProblems: true,
    options: ['waited', 'went_store', 'mall_national', 'asked_someone', 'didnt_buy', 'other'],
  },
  {
    id: 'buys',
    kind: 'multi',
    max: 2,
    options: [
      'cooked_food',
      'groceries',
      'medicine',
      'water_rice_lpg',
      'clothes',
      'hardware',
      'other',
    ],
  },
];

const business: readonly SurveyQuestion[] = [
  {
    id: 'recordSales',
    kind: 'multi',
    options: [
      'notebook',
      'calculator_memory',
      'spreadsheet',
      'cash_register',
      'pos_app',
      'dont_record',
    ],
  },
  {
    id: SURVEY_PROBLEMS,
    kind: 'multi',
    shuffle: true,
    options: [
      'stockout',
      'cash_mismatch',
      'utang',
      'missed_online',
      'supplier_hours',
      'profit_unknown',
      'commissions',
      SURVEY_NONE,
    ],
  },
  { id: SURVEY_WORST, kind: 'pick', from: SURVEY_PROBLEMS },
  {
    id: 'cost',
    kind: 'single',
    afterProblems: true,
    options: ['under_500', 'from_500', 'from_2001', 'over_5000', 'time', 'not_sure'],
  },
  {
    id: 'channels',
    kind: 'multi',
    options: [
      'store_only',
      'facebook',
      'grab',
      'foodpanda',
      'marketplace',
      'peddlr',
      'loyverse',
      'other_app',
    ],
  },
  {
    id: 'appSpend',
    kind: 'single',
    options: ['zero', 'up_to_199', 'from_200', 'from_600', 'not_sure'],
  },
  {
    id: 'restock',
    kind: 'single',
    options: ['supplier_delivers', 'agent', 'market', 'online', 'other'],
  },
];

export const SURVEY_QUESTIONS: Readonly<Record<SurveyRole, readonly SurveyQuestion[]>> = {
  customer,
  merchant_owner: business,
};

/** Option id, a list of them, free text, or null for "skipped". */
export type SurveyAnswer = string | string[] | null;
export type SurveyAnswers = Record<string, SurveyAnswer>;
/** Question id -> option ids in the order shown. */
export type SurveyOrderShown = Record<string, string[]>;

export function surveyQuestion(role: SurveyRole, id: string): SurveyQuestion | undefined {
  return SURVEY_QUESTIONS[role].find((q) => q.id === id);
}

/** The real problems picked; [] when skipped, "None of these", or not answered yet. */
export function problemPicks(answers: SurveyAnswers): string[] {
  const value = answers[SURVEY_PROBLEMS];
  return Array.isArray(value) ? value.filter((v) => v !== SURVEY_NONE) : [];
}

/**
 * Whether a question is asked, given the answers so far. Before the problem question is answered,
 * the questions after it count as asked (the total can shrink once it is answered).
 */
export function isQuestionAsked(q: SurveyQuestion, answers: SurveyAnswers): boolean {
  const dependent = q.kind === 'pick' || (q.kind === 'single' && q.afterProblems);
  if (!dependent) return true;
  if (!(SURVEY_PROBLEMS in answers)) return true;
  const picks = problemPicks(answers);
  // With one problem, "most" is filled in automatically and not asked.
  return q.kind === 'pick' ? picks.length > 1 : picks.length > 0;
}

export function askedQuestions(role: SurveyRole, answers: SurveyAnswers): SurveyQuestion[] {
  return SURVEY_QUESTIONS[role].filter((q) => isQuestionAsked(q, answers));
}

/** Where someone resumes: the first asked question without an answer, or the last screen. */
export function resumeQuestion(role: SurveyRole, answers: SurveyAnswers): string | 'last' {
  return askedQuestions(role, answers).find((q) => !(q.id in answers))?.id ?? 'last';
}

/** The asked question after (or before) `id`, given the answers now. */
export function adjacentQuestion(
  role: SurveyRole,
  answers: SurveyAnswers,
  id: string,
  step: 1 | -1,
): string | 'last' | null {
  const all = SURVEY_QUESTIONS[role];
  for (let i = all.findIndex((q) => q.id === id) + step; i >= 0 && i < all.length; i += step) {
    const q = all[i];
    if (q && isQuestionAsked(q, answers)) return q.id;
  }
  return step === 1 ? 'last' : null;
}

/**
 * Why an answer is refused, or null when it is fine. Skipping (null) is always allowed for a
 * question that is asked.
 */
export function surveyAnswerError(
  role: SurveyRole,
  answers: SurveyAnswers,
  id: string,
  value: SurveyAnswer,
): string | null {
  const q = surveyQuestion(role, id);
  if (!q) return 'Unknown question';
  if (!isQuestionAsked(q, answers)) return 'This question is not asked';
  if (value === null) return null;
  if (q.kind === 'pick') {
    return typeof value === 'string' && problemPicks(answers).includes(value)
      ? null
      : 'Choose one of your answers';
  }
  if (q.kind === 'single') {
    return typeof value === 'string' && q.options.includes(value) ? null : 'Choose one option';
  }
  if (!Array.isArray(value) || value.length === 0) return 'Choose at least one option';
  if (new Set(value).size !== value.length) return 'An option is repeated';
  if (value.some((v) => !q.options.includes(v))) return 'Unknown option';
  if (q.max && value.length > q.max) return `Choose up to ${q.max}`;
  if (value.includes(SURVEY_NONE) && value.length > 1) return '"None of these" stands alone';
  return null;
}

/**
 * Saves one answer and applies the rules: one problem fills in "most"; "most" must stay one of
 * the picks; answers to questions no longer asked are dropped.
 */
export function applySurveyAnswer(
  role: SurveyRole,
  answers: SurveyAnswers,
  id: string,
  value: SurveyAnswer,
): SurveyAnswers {
  const next: SurveyAnswers = { ...answers, [id]: value };
  const picks = problemPicks(next);
  let dropWorst = false;
  if (id === SURVEY_PROBLEMS) {
    const [only] = picks;
    if (picks.length === 1 && only) next[SURVEY_WORST] = only;
    // An automatic "most" (one problem before) is asked properly once there are more.
    else dropWorst = problemPicks(answers).length <= 1;
  }
  return Object.fromEntries(
    Object.entries(next).filter(([key, v]) => {
      if (key === SURVEY_WORST && dropWorst) return false;
      const q = surveyQuestion(role, key);
      if (!q) return true;
      if (q.kind === 'pick') {
        return picks.length > 0 && (v === null || (typeof v === 'string' && picks.includes(v)));
      }
      return isQuestionAsked(q, next);
    }),
  );
}

/** "None of these" clears the other picks, and the reverse; respects the question's max. */
export function toggleSurveyOption(q: SurveyQuestion, picked: string[], option: string): string[] {
  if (picked.includes(option)) return picked.filter((v) => v !== option);
  if (option === SURVEY_NONE) return [SURVEY_NONE];
  const rest = picked.filter((v) => v !== SURVEY_NONE);
  if (q.kind === 'multi' && q.max && rest.length >= q.max) return rest;
  return [...rest, option];
}

/** Each shuffled question's options in a random order, "None of these" last. */
export function shuffledOrder(role: SurveyRole, random: () => number): SurveyOrderShown {
  const order: SurveyOrderShown = {};
  for (const q of SURVEY_QUESTIONS[role]) {
    if (q.kind !== 'multi' || !q.shuffle) continue;
    const list = q.options.filter((o) => o !== SURVEY_NONE);
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const a = list[i];
      const b = list[j];
      if (a !== undefined && b !== undefined) [list[i], list[j]] = [b, a];
    }
    order[q.id] = q.options.includes(SURVEY_NONE) ? [...list, SURVEY_NONE] : list;
  }
  return order;
}

// --- API shapes ---

const optionId = z.string().min(1).max(40);
export const surveyAnswerSchema = z.union([optionId, z.array(optionId).max(12), z.null()]);
export const surveyRoleSchema = z.enum(SURVEY_ROLES);

export const waitlistSurveyParamsSchema = z.object({ role: surveyRoleSchema });
export const waitlistSurveyAnswerParamsSchema = z.object({
  role: surveyRoleSchema,
  questionId: z.string().min(1).max(40),
});
export const waitlistSurveyAnswerInputSchema = z.object({ value: surveyAnswerSchema });
export type WaitlistSurveyAnswerInput = z.infer<typeof waitlistSurveyAnswerInputSchema>;

export const waitlistSurveyFinishInputSchema = z.object({
  fixFirst: z
    .string()
    .trim()
    .max(SURVEY_FIX_FIRST_MAX)
    .nullish()
    .transform((v) => v || null),
  /** "You can contact me for a 15-minute chat about my answers." Never pre-ticked. */
  contact: z.boolean(),
});
export type WaitlistSurveyFinishInput = z.input<typeof waitlistSurveyFinishInputSchema>;

export const waitlistSurveySchema = z.object({
  role: surveyRoleSchema,
  version: z.number().int(),
  started: z.boolean(),
  completed: z.boolean(),
  answers: z.record(z.string(), z.union([surveyAnswerSchema, z.string()])),
  orderShown: z.record(z.string(), z.array(z.string())),
  /** The latest research-contact choice. */
  contact: z.boolean(),
});
export type WaitlistSurvey = z.infer<typeof waitlistSurveySchema>;
