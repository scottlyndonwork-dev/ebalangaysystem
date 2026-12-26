import { describe, expect, it } from 'vitest';
import {
  adjacentQuestion,
  applySurveyAnswer,
  askedQuestions,
  resumeQuestion,
  shuffledOrder,
  SURVEY_QUESTIONS,
  surveyAnswerError,
  surveyQuestion,
  toggleSurveyOption,
  waitlistSurveyFinishInputSchema,
  type SurveyAnswers,
  type SurveyQuestion,
  type SurveyRole,
} from './survey.js';

const ids = (role: SurveyRole, a: SurveyAnswers) => askedQuestions(role, a).map((q) => q.id);

describe('survey definitions', () => {
  it('has 6 customer and 7 business questions, in the spec order', () => {
    expect(SURVEY_QUESTIONS.customer.map((q) => q.id)).toEqual([
      'orders30',
      'lastOrder',
      'problems',
      'worst',
      'action',
      'buys',
    ]);
    expect(SURVEY_QUESTIONS.merchant_owner.map((q) => q.id)).toEqual([
      'recordSales',
      'problems',
      'worst',
      'cost',
      'channels',
      'appSpend',
      'restock',
    ]);
  });
});

describe('which questions are asked', () => {
  it('asks all of them until the problem question is answered', () => {
    expect(ids('customer', {})).toHaveLength(6);
    expect(ids('merchant_owner', { recordSales: ['notebook'] })).toHaveLength(7);
  });

  it('skips "most" and its follow-up after "None of these" or a skipped problem question', () => {
    for (const problems of [['none'], null]) {
      expect(ids('customer', { problems })).toEqual(['orders30', 'lastOrder', 'problems', 'buys']);
      expect(ids('merchant_owner', { problems })).toEqual([
        'recordSales',
        'problems',
        'channels',
        'appSpend',
        'restock',
      ]);
    }
  });

  it('skips "most" but keeps the follow-up with exactly one problem', () => {
    expect(ids('customer', { problems: ['scam'] })).toEqual([
      'orders30',
      'lastOrder',
      'problems',
      'action',
      'buys',
    ]);
    expect(ids('customer', { problems: ['scam', 'payment'] })).toContain('worst');
  });
});

describe('applying answers', () => {
  it('fills in "most" when only one problem was picked', () => {
    const a = applySurveyAnswer('customer', {}, 'problems', ['scam']);
    expect(a).toEqual({ problems: ['scam'], worst: 'scam' });
  });

  it('drops "most" and the follow-up when problems change to "None of these"', () => {
    let a: SurveyAnswers = { problems: ['scam', 'payment'], worst: 'payment', action: 'waited' };
    a = applySurveyAnswer('customer', a, 'problems', ['none']);
    expect(a).toEqual({ problems: ['none'] });
  });

  it('keeps "most" only while it is still one of the picks', () => {
    const base: SurveyAnswers = { problems: ['scam', 'payment', 'late_reply'], worst: 'payment' };
    expect(applySurveyAnswer('customer', base, 'problems', ['payment', 'scam']).worst).toBe(
      'payment',
    );
    expect(
      applySurveyAnswer('customer', base, 'problems', ['scam', 'late_reply']).worst,
    ).toBeUndefined();
    expect(applySurveyAnswer('customer', base, 'problems', ['late_reply']).worst).toBe(
      'late_reply',
    );
  });

  it('asks "most" again when a second problem is added after an automatic one', () => {
    const one = applySurveyAnswer('customer', {}, 'problems', ['scam']);
    const two = applySurveyAnswer('customer', one, 'problems', ['scam', 'payment']);
    expect(two.worst).toBeUndefined();
    expect(resumeQuestion('customer', { orders30: 'none', lastOrder: 'grab', ...two })).toBe(
      'worst',
    );
  });

  it('records a skip as null', () => {
    expect(applySurveyAnswer('customer', {}, 'orders30', null)).toEqual({ orders30: null });
  });
});

describe('validating answers', () => {
  const err = (role: SurveyRole, a: SurveyAnswers, id: string, v: unknown) =>
    surveyAnswerError(role, a, id, v as never);

  it('accepts valid answers and skips', () => {
    expect(err('customer', {}, 'orders30', 'three_five')).toBeNull();
    expect(err('customer', {}, 'problems', ['scam', 'payment'])).toBeNull();
    expect(err('customer', {}, 'buys', ['groceries', 'medicine'])).toBeNull();
    expect(err('customer', {}, 'buys', null)).toBeNull();
  });

  it('refuses unknown questions, options and shapes', () => {
    expect(err('customer', {}, 'cost', 'time')).not.toBeNull();
    expect(err('customer', {}, 'orders30', 'lots')).not.toBeNull();
    expect(err('customer', {}, 'orders30', ['none'])).not.toBeNull();
    expect(err('customer', {}, 'problems', [])).not.toBeNull();
    expect(err('customer', {}, 'problems', ['scam', 'scam'])).not.toBeNull();
  });

  it('keeps "None of these" alone and "buys" to 2', () => {
    expect(err('customer', {}, 'problems', ['none', 'scam'])).not.toBeNull();
    expect(err('customer', {}, 'buys', ['groceries', 'medicine', 'clothes'])).not.toBeNull();
  });

  it('takes "most" only from the person\'s picks, and only when it is asked', () => {
    const a: SurveyAnswers = { problems: ['scam', 'payment'] };
    expect(err('customer', a, 'worst', 'payment')).toBeNull();
    expect(err('customer', a, 'worst', 'late_reply')).not.toBeNull();
    expect(err('customer', { problems: ['none'] }, 'worst', null)).not.toBeNull();
    expect(err('customer', { problems: ['scam'] }, 'worst', 'scam')).not.toBeNull();
    expect(err('merchant_owner', { problems: null }, 'cost', 'time')).not.toBeNull();
  });
});

describe('moving through the questions', () => {
  it('resumes at the first unanswered question, then the last screen', () => {
    expect(resumeQuestion('customer', {})).toBe('orders30');
    expect(resumeQuestion('customer', { orders30: 'none', lastOrder: null })).toBe('problems');
    expect(
      resumeQuestion('customer', {
        orders30: 'none',
        lastOrder: 'grab',
        problems: ['none'],
        buys: ['groceries'],
      }),
    ).toBe('last');
  });

  it('goes forward and back past questions that are not asked', () => {
    const a: SurveyAnswers = { problems: ['scam'], worst: 'scam' };
    expect(adjacentQuestion('customer', a, 'problems', 1)).toBe('action');
    expect(adjacentQuestion('customer', a, 'action', -1)).toBe('problems');
    expect(adjacentQuestion('customer', a, 'buys', 1)).toBe('last');
    expect(adjacentQuestion('customer', a, 'orders30', -1)).toBeNull();
  });
});

describe('choosing several', () => {
  const problems = surveyQuestion('customer', 'problems') as SurveyQuestion;
  const buys = surveyQuestion('customer', 'buys') as SurveyQuestion;

  it('"None of these" clears the other picks, and the reverse', () => {
    expect(toggleSurveyOption(problems, ['scam', 'payment'], 'none')).toEqual(['none']);
    expect(toggleSurveyOption(problems, ['none'], 'scam')).toEqual(['scam']);
    expect(toggleSurveyOption(problems, ['scam'], 'scam')).toEqual([]);
  });

  it('stops at the maximum', () => {
    expect(toggleSurveyOption(buys, ['groceries', 'medicine'], 'clothes')).toEqual([
      'groceries',
      'medicine',
    ]);
  });
});

describe('shuffled order', () => {
  it('shuffles the problem options per person with "None of these" last', () => {
    const seq = [0.9, 0.1, 0.5, 0.3, 0.7, 0.2, 0.8];
    let i = 0;
    const order = shuffledOrder('customer', () => seq[i++ % seq.length] ?? 0);
    const options = (surveyQuestion('customer', 'problems') as { options: readonly string[] })
      .options;
    expect(Object.keys(order)).toEqual(['problems']);
    expect(order.problems).toHaveLength(options.length);
    expect(new Set(order.problems)).toEqual(new Set(options));
    expect(order.problems?.at(-1)).toBe('none');
    expect(order.problems).not.toEqual(options);
  });
});

describe('last screen', () => {
  it('trims the text, treats blank as none, and needs an explicit contact choice', () => {
    expect(waitlistSurveyFinishInputSchema.parse({ fixFirst: '  ', contact: false })).toEqual({
      fixFirst: null,
      contact: false,
    });
    expect(waitlistSurveyFinishInputSchema.safeParse({ fixFirst: 'x' }).success).toBe(false);
    expect(
      waitlistSurveyFinishInputSchema.safeParse({ fixFirst: 'x'.repeat(1001), contact: true })
        .success,
    ).toBe(false);
  });
});
