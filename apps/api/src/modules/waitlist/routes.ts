import {
  ErrorCode,
  waitlistCodeInputSchema,
  waitlistCodeResponseSchema,
  waitlistDetailsInputSchema,
  waitlistMeSchema,
  waitlistVerifyInputSchema,
  waitlistVerifyResponseSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { AppError } from '../../lib/errors.js';
import { authenticate, setSessionCookies } from '../../plugins/auth.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { waitlistService } from './service.js';

const tags = ['waitlist'];
const config = { rateLimit: RATE_LIMITS.waitlist };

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

  r.get('/me', { schema: { tags, response: { 200: waitlistMeSchema } }, config }, async (req) =>
    waitlist.me(await waitlistUser(req)),
  );

  r.put(
    '/me/details',
    {
      schema: { tags, body: waitlistDetailsInputSchema, response: { 200: waitlistMeSchema } },
      config,
    },
    async (req) => waitlist.saveDetails(await waitlistUser(req), req.body),
  );
}
