import { z } from 'zod';
import { isButuanBarangay } from './barangays.js';
import { OUTSIDE_BUTUAN, waitlistEventNameSchema, waitlistRoleSchema } from './constants.js';
import { SURVEY_QUESTIONS } from './survey.js';

const QUESTION_IDS = new Set(
  Object.values(SURVEY_QUESTIONS).flatMap((questions) => questions.map((q) => q.id)),
);

/**
 * One anonymous funnel event from the waitlist site. No names, numbers or user ids: the session
 * is a random id kept in the browser, and question_answered carries the question id only.
 */
export const waitlistEventInputSchema = z
  .object({
    sessionId: z.uuid(),
    name: waitlistEventNameSchema,
    role: waitlistRoleSchema.optional(),
    source: z.string().trim().max(64).optional(),
    campaign: z.string().trim().max(64).optional(),
    /** A Butuan barangay code or "outside"; known once details are saved. */
    barangayCode: z
      .string()
      .refine((v) => v === OUTSIDE_BUTUAN || isButuanBarangay(v))
      .optional(),
    questionId: z
      .string()
      .refine((v) => QUESTION_IDS.has(v))
      .optional(),
  })
  .refine((e) => (e.name === 'question_answered') === (e.questionId !== undefined), {
    path: ['questionId'],
    message: 'questionId goes with question_answered only',
  });
export type WaitlistEventInput = z.input<typeof waitlistEventInputSchema>;
