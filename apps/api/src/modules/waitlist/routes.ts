import {
  ErrorCode,
  waitlistCodeInputSchema,
  waitlistCodeResponseSchema,
  waitlistDetailsInputSchema,
  waitlistEventInputSchema,
  waitlistMeSchema,
  waitlistNewsInputSchema,
  waitlistSurveyAnswerInputSchema,
  waitlistSurveyAnswerParamsSchema,
  waitlistSurveyFinishInputSchema,
  waitlistSurveyParamsSchema,
  waitlistSurveySchema,
  waitlistVerifyInputSchema,
  waitlistVerifyResponseSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { AppError } from '../../lib/errors.js';
import { authenticate, clearSessionCookies, setSessionCookies } from '../../plugins/auth.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { waitlistService } from './service.js';
import { surveyService } from './survey.js';

const tags = ['waitlist'];
const config = { rateLimit: RATE_LIMITS.waitlist };
const sessionConfig = { rateLimit: RATE_LIMITS.waitlistSession };

/** Only sessions made by the waitlist site; its tokens open nothing else either. */
async function waitlistUser(req: FastifyRequest): Promise<string> {
  const auth = await authenticate(req);
  if (auth.app !== 'waitlist') throw new AppError(ErrorCode.FORBIDDEN, 'Use the waitlist site');
  return auth.userId;
}

/** /v1/waitlist/*. Called by the waitlist site's server, which keeps the cookies. */
export async function waitlistRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const waitlist = waitlistService(app);
  const survey = surveyService(app);

  r.post(
    '/code',
    {
      schema: {
        tags,
        body: waitlistCodeInputSchema,
        response: { 200: waitlistCodeResponseSchema },
      },
      config,
    },
    (req) => waitlist.requestCode(req.body, req),
  );

  r.post(
    '/verify',
    {
      schema: {
        tags,
        body: waitlistVerifyInputSchema,
        response: { 200: waitlistVerifyResponseSchema },
      },
      config,
    },
    async (req, reply) => {
      const { result, session } = await waitlist.verify(req.body, req);
      if (session) setSessionCookies(reply, session);
      return result;
    },
  );

  /** Anonymous: stored with the browser's random visit id, never the account, even when signed in. */
  r.post(
    '/events',
    {
      schema: { tags, body: waitlistEventInputSchema },
      config: { rateLimit: RATE_LIMITS.waitlistEvents },
    },
    async (req, reply) => {
      const e = req.body;
      await app.db.waitlistEvent.create({
        data: {
          sessionId: e.sessionId,
          name: e.name,
          role: e.role ?? null,
          source: e.source || null,
          campaign: e.campaign || null,
          barangayCode: e.barangayCode ?? null,
          questionId: e.questionId ?? null,
        },
      });
      return reply.code(204).send();
    },
  );

  r.get(
    '/me',
    { schema: { tags, response: { 200: waitlistMeSchema } }, config: sessionConfig },
    async (req) => waitlist.me(await waitlistUser(req)),
  );

  r.put(
    '/me/details',
    {
      schema: { tags, body: waitlistDetailsInputSchema, response: { 200: waitlistMeSchema } },
      config: sessionConfig,
    },
    async (req) => waitlist.saveDetails(await waitlistUser(req), req.body),
  );

  r.put(
    '/me/news',
    {
      schema: { tags, body: waitlistNewsInputSchema, response: { 200: waitlistMeSchema } },
      config: sessionConfig,
    },
    async (req) => waitlist.setNews(await waitlistUser(req), req.body.news),
  );

  /** Deletes the account: details, answers and every sign-in. Safe to repeat. */
  r.delete('/me', { schema: { tags }, config: sessionConfig }, async (req, reply) => {
    await waitlist.deleteMe(await waitlistUser(req));
    clearSessionCookies(reply);
    return reply.code(204).send();
  });

  const surveySchema = { tags, response: { 200: waitlistSurveySchema } };

  r.get(
    '/survey/:role',
    { schema: { ...surveySchema, params: waitlistSurveyParamsSchema }, config: sessionConfig },
    async (req) => survey.get(await waitlistUser(req), req.params.role),
  );

  r.post(
    '/survey/:role/start',
    { schema: { ...surveySchema, params: waitlistSurveyParamsSchema }, config: sessionConfig },
    async (req) => survey.start(await waitlistUser(req), req.params.role),
  );

  r.put(
    '/survey/:role/answers/:questionId',
    {
      schema: {
        ...surveySchema,
        params: waitlistSurveyAnswerParamsSchema,
        body: waitlistSurveyAnswerInputSchema,
      },
      config: sessionConfig,
    },
    async (req) =>
      survey.answer(
        await waitlistUser(req),
        req.params.role,
        req.params.questionId,
        req.body.value,
      ),
  );

  r.post(
    '/survey/:role/finish',
    {
      schema: {
        ...surveySchema,
        params: waitlistSurveyParamsSchema,
        body: waitlistSurveyFinishInputSchema,
      },
      config: sessionConfig,
    },
    async (req) => survey.finish(await waitlistUser(req), req.params.role, req.body),
  );
}
