import {
  createFollowerPushInputSchema,
  cursorPageSchema,
  followerPushPageQuerySchema,
  followerPushQuotaSchema,
  followerPushSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { requireMerchantPermission } from '../../plugins/auth.js';
import { followerPushQuota, listFollowerPushes, sendFollowerPush } from './service.js';

const tags = ['followers'];
const params = z.object({ merchantId: z.uuid() });

/** /v1/merchants/:merchantId/follower-pushes */
export async function followerPushRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = requireMerchantPermission('promos.manage');

  r.get(
    '/:merchantId/follower-pushes',
    {
      schema: {
        tags,
        summary: 'Messages the store sent to its followers, newest first',
        params,
        querystring: followerPushPageQuerySchema,
        response: { 200: cursorPageSchema(followerPushSchema) },
      },
      preHandler,
    },
    async (req) => listFollowerPushes(app.db, req.params.merchantId, req.query),
  );

  r.get(
    '/:merchantId/follower-pushes/quota',
    {
      schema: {
        tags,
        summary: 'Followers and how many messages are left today',
        params,
        response: { 200: followerPushQuotaSchema },
      },
      preHandler,
    },
    async (req) => followerPushQuota(app.db, req.params.merchantId),
  );

  r.post(
    '/:merchantId/follower-pushes',
    {
      schema: {
        tags,
        summary: 'Push a message to every follower (a few per day)',
        params,
        body: createFollowerPushInputSchema,
        response: { 201: followerPushSchema },
      },
      preHandler,
    },
    async (req, reply) =>
      reply.status(201).send(await sendFollowerPush(app.db, req, req.params.merchantId, req.body)),
  );
}
