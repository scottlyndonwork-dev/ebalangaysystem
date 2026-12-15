import {
  applyReferralInputSchema,
  cursorPageSchema,
  referralOverviewSchema,
  referralSchema,
  referralsQuerySchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth, requireMerchantPermission, requireRole } from '../../plugins/auth.js';
import {
  applyReferral,
  listReferrals,
  ownerOf,
  type ReferralParty,
  referralOverview,
} from './service.js';

const tags = ['referrals'];

/** /v1/me and /v1/rider: GET and POST /referral, GET /referrals. */
const personRoutes =
  (kind: 'customer' | 'rider') =>
  async (app: FastifyInstance): Promise<void> => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const preHandler = kind === 'rider' ? requireRole('rider') : requireAuth;
    const party = (userId: string): ReferralParty => ({ kind, userId, merchantId: null });

    r.get(
      '/referral',
      { schema: { tags, response: { 200: referralOverviewSchema } }, preHandler },
      async (req) => referralOverview(app.db, party(authOf(req).userId)),
    );

    r.post(
      '/referral',
      {
        schema: {
          tags,
          summary: 'Enter the code of whoever invited you',
          body: applyReferralInputSchema,
          response: { 201: referralOverviewSchema },
        },
        preHandler,
      },
      async (req, reply) => {
        const p = party(authOf(req).userId);
        await applyReferral(app.db, p, req.body.code);
        return reply.status(201).send(await referralOverview(app.db, p));
      },
    );

    r.get(
      '/referrals',
      {
        schema: {
          tags,
          querystring: referralsQuerySchema,
          response: { 200: cursorPageSchema(referralSchema) },
        },
        preHandler,
      },
      async (req) => listReferrals(app.db, party(authOf(req).userId), req.query),
    );
  };

export const customerReferralRoutes = personRoutes('customer');
export const riderReferralRoutes = personRoutes('rider');

/**
 * /v1/merchants/:merchantId: the same for stores. Runs outside the merchant's RLS context because
 * it has to look up the other store; every query is limited to this store's own referrals.
 */
export async function merchantReferralRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ merchantId: z.uuid() });
  const party = async (merchantId: string): Promise<ReferralParty> => ({
    kind: 'merchant',
    userId: await ownerOf(app.db, merchantId),
    merchantId,
  });

  r.get(
    '/:merchantId/referral',
    {
      schema: { tags, params, response: { 200: referralOverviewSchema } },
      preHandler: requireMerchantPermission('promos.manage'),
    },
    async (req) => referralOverview(app.db, await party(req.params.merchantId)),
  );

  r.post(
    '/:merchantId/referral',
    {
      schema: {
        tags,
        params,
        body: applyReferralInputSchema,
        response: { 201: referralOverviewSchema },
      },
      preHandler: requireMerchantPermission('settings.edit'),
    },
    async (req, reply) => {
      const p = await party(req.params.merchantId);
      await applyReferral(app.db, p, req.body.code);
      return reply.status(201).send(await referralOverview(app.db, p));
    },
  );

  r.get(
    '/:merchantId/referrals',
    {
      schema: {
        tags,
        params,
        querystring: referralsQuerySchema,
        response: { 200: cursorPageSchema(referralSchema) },
      },
      preHandler: requireMerchantPermission('promos.manage'),
    },
    async (req) => listReferrals(app.db, await party(req.params.merchantId), req.query),
  );
}
