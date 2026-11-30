import {
  currentOfferSchema,
  declineOfferInputSchema,
  offerParamsSchema,
  riderJobSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import { acceptOffer, currentOffer, declineOffer } from '../dispatch/offers.js';

/** /v1/rider/offers — the rider's job offers (one open at a time). */
export async function riderOfferRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['rider-offers'];
  const riderOnly = requireRole('rider');

  r.get(
    '/current',
    { schema: { tags, response: { 200: currentOfferSchema } }, preHandler: riderOnly },
    async (req) => ({ offer: await currentOffer(app.db, authOf(req).userId) }),
  );

  r.post(
    '/:offerId/accept',
    {
      schema: { tags, params: offerParamsSchema, response: { 200: riderJobSchema } },
      preHandler: riderOnly,
    },
    async (req) => acceptOffer({ db: app.db }, authOf(req).userId, req.params.offerId),
  );

  r.post(
    '/:offerId/decline',
    {
      schema: { tags, params: offerParamsSchema, body: declineOfferInputSchema },
      preHandler: riderOnly,
    },
    async (req, reply) => {
      await declineOffer(
        { db: app.db, redis: app.redis },
        authOf(req).userId,
        req.params.offerId,
        req.body,
      );
      return reply.code(204).send();
    },
  );
}
