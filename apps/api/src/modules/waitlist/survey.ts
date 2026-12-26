import { randomInt } from 'node:crypto';
import {
  applySurveyAnswer,
  ErrorCode,
  shuffledOrder,
  SURVEY_FIX_FIRST,
  SURVEY_VERSION,
  surveyAnswerError,
  WAITLIST_CONSENT_VERSION,
  type SurveyAnswer,
  type SurveyAnswers,
  type SurveyOrderShown,
  type SurveyRole,
  type WaitlistSurvey,
  type waitlistSurveyFinishInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import type { Tx } from '../../db.js';
import type { Prisma, SurveyResponse } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';

type FinishInput = z.output<typeof waitlistSurveyFinishInputSchema>;

/** Uniform in [0, 1) from the crypto source: the shown order must not be guessable or biased. */
const secureRandom = () => randomInt(0, 2 ** 47) / 2 ** 47;

/**
 * The questionnaire. Answers live in survey_responses with no name or number; the only tie to the
 * person is survey_response_links. One response per person per role; each answer is saved as
 * it is given.
 */
export function surveyService(app: FastifyInstance) {
  const { db } = app;

  /** The person's profile, if they joined with this role. */
  async function member(userId: string, role: SurveyRole) {
    const user = await db.user.findUnique({
      where: { id: userId },
      include: { waitlistSignups: { select: { role: true } }, waitlistProfile: true },
    });
    if (!user || user.deletedAt || !user.waitlistProfile) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, 'Sign in required');
    }
    if (!user.waitlistSignups.some((s) => s.role === role)) {
      throw new AppError(ErrorCode.FORBIDDEN, 'Join with this role first');
    }
    return user.waitlistProfile;
  }

  const findResponse = (tx: Tx | typeof db, userId: string, role: SurveyRole) =>
    tx.surveyResponse.findFirst({ where: { role, link: { userId } } });

  async function contactChoice(userId: string) {
    const row = await db.consent.findFirst({
      where: { userId, purpose: 'research_contact' },
      orderBy: { createdAt: 'desc' },
      select: { granted: true },
    });
    return row?.granted ?? false;
  }

  async function state(
    userId: string,
    role: SurveyRole,
    row: SurveyResponse | null,
  ): Promise<WaitlistSurvey> {
    return {
      role,
      version: row?.surveyVersion ?? SURVEY_VERSION,
      started: row !== null,
      completed: row?.completedAt != null,
      answers: (row?.answers ?? {}) as SurveyAnswers,
      orderShown: (row?.orderShown ?? {}) as SurveyOrderShown,
      contact: await contactChoice(userId),
    };
  }

  /** The person's response, locked for this transaction. */
  async function lockedResponse(tx: Tx, userId: string, role: SurveyRole) {
    const row = await findResponse(tx, userId, role);
    if (!row) throw new AppError(ErrorCode.CONFLICT, 'Start the questions first');
    await tx.$queryRaw`SELECT id FROM survey_responses WHERE id = ${row.id}::uuid FOR UPDATE`;
    const fresh = await tx.surveyResponse.findUniqueOrThrow({ where: { id: row.id } });
    if (fresh.completedAt) throw new AppError(ErrorCode.CONFLICT, 'These questions are finished');
    return fresh;
  }

  async function get(userId: string, role: SurveyRole): Promise<WaitlistSurvey> {
    await member(userId, role);
    return state(userId, role, await findResponse(db, userId, role));
  }

  /** Creates the response (once) with this person's shuffled order. Safe to repeat. */
  async function start(userId: string, role: SurveyRole): Promise<WaitlistSurvey> {
    const profile = await member(userId, role);
    const row = await db.$transaction(async (tx) => {
      // One response per person and role, even when two tabs start at once.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const found = await findResponse(tx, userId, role);
      if (found) return found;
      return tx.surveyResponse.create({
        data: {
          role,
          barangayCode: profile.barangayCode,
          outsideButuan: profile.outsideCity !== null,
          surveyVersion: SURVEY_VERSION,
          orderShown: shuffledOrder(role, secureRandom) as Prisma.InputJsonValue,
          link: { create: { userId } },
        },
      });
    });
    return state(userId, role, row);
  }

  async function answer(
    userId: string,
    role: SurveyRole,
    questionId: string,
    value: SurveyAnswer,
  ): Promise<WaitlistSurvey> {
    await member(userId, role);
    const row = await db.$transaction(async (tx) => {
      const current = await lockedResponse(tx, userId, role);
      const answers = current.answers as SurveyAnswers;
      const problem = surveyAnswerError(role, answers, questionId, value);
      if (problem) {
        throw new AppError(ErrorCode.VALIDATION_FAILED, problem, { fields: ['value'] });
      }
      const next = applySurveyAnswer(role, answers, questionId, value);
      return tx.surveyResponse.update({
        where: { id: current.id },
        data: { answers: next as Prisma.InputJsonValue },
      });
    });
    return state(userId, role, row);
  }

  /** The last screen: optional text, the research-contact choice, and done. */
  async function finish(
    userId: string,
    role: SurveyRole,
    input: FinishInput,
  ): Promise<WaitlistSurvey> {
    const profile = await member(userId, role);
    const contactBefore = await contactChoice(userId);
    const row = await db.$transaction(async (tx) => {
      const current = await lockedResponse(tx, userId, role);
      const answers = { ...(current.answers as SurveyAnswers) };
      if (input.fixFirst) answers[SURVEY_FIX_FIRST] = input.fixFirst;
      if (input.contact !== contactBefore) {
        // A separate choice from the account and from news; refusing never blocks anything.
        await tx.consent.create({
          data: {
            userId,
            purpose: 'research_contact',
            granted: input.contact,
            textVersion: WAITLIST_CONSENT_VERSION,
          },
        });
      }
      return tx.surveyResponse.update({
        where: { id: current.id },
        data: {
          answers: answers as Prisma.InputJsonValue,
          completedAt: new Date(),
          barangayCode: profile.barangayCode,
          outsideButuan: profile.outsideCity !== null,
        },
      });
    });
    return state(userId, role, row);
  }

  return { get, start, answer, finish };
}
