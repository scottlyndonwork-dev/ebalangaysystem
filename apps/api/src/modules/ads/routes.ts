import {
  adCampaignSchema,
  adImpressionsInputSchema,
  adminAdCampaignsQuerySchema,
  adminStopAdInputSchema,
  adOptionsSchema,
  adPerformanceSchema,
  adTapInputSchema,
  adTapResultSchema,
  createAdCampaignInputSchema,
  cursorPageSchema,
  idParamsSchema,
  merchantAdCampaignsQuerySchema,
  publicAdListSchema,
  publicAdsQuerySchema,
  updateAdCampaignInputSchema,
  uploadedPhotoSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import { registerPhotoUpload, storeUserPhoto } from '../../lib/upload.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import {
  authenticate,
  authOf,
  merchantAccessOf,
  requireAuth,
  requireMerchantPermission,
} from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { recordImpressions, recordTap, serveAds } from './serve.js';
import {
  activateAd,
  adCreativePrefix,
  adOptions,
  adPerformance,
  adStatusWhere,
  createAd,
  endAd,
  loadAd,
  oneAd,
  pauseAd,
  presentAds,
  stopAdByAdmin,
  updateAd,
} from './service.js';

const tags = ['ads'];
const merchantParams = z.object({ merchantId: z.uuid() });
const adParams = merchantParams.extend({ adId: z.uuid() });

/** /v1/merchants/:merchantId/ad-campaigns — the store's own hyperlocal ads. */
export async function merchantAdRoutes(app: FastifyInstance): Promise<void> {
  await registerPhotoUpload(app);
  const r = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = requireMerchantPermission('promos.manage');
  const deps = { storage: app.storage };

  r.get(
    '/:merchantId/ad-campaigns/options',
    {
      schema: {
        tags,
        summary: 'Limits, areas with their barangays, and the balance (with finance.view)',
        params: merchantParams,
        response: { 200: adOptionsSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId } = req.params;
      const canSeeBalance = merchantAccessOf(req).permissions.includes('finance.view');
      return withMerchantContext(app.db, merchantId, (tx) =>
        adOptions(tx, merchantId, canSeeBalance),
      );
    },
  );

  r.post(
    '/:merchantId/ad-campaigns/creative',
    {
      schema: {
        tags,
        summary: 'Upload the ad picture; send its fileKey as creativeFileKey',
        params: merchantParams,
        response: { 201: uploadedPhotoSchema },
      },
      preHandler,
    },
    async (req, reply) =>
      reply
        .status(201)
        .send(
          await storeUserPhoto(app.storage, 'public', adCreativePrefix(req.params.merchantId), req),
        ),
  );

  r.get(
    '/:merchantId/ad-campaigns',
    {
      schema: {
        tags,
        summary: 'Newest first, with views, taps, orders and spend',
        params: merchantParams,
        querystring: merchantAdCampaignsQuerySchema,
        response: { 200: cursorPageSchema(adCampaignSchema) },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, status } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.adCampaign.findMany({
          where: { merchantId, ...adStatusWhere(status) },
          orderBy: { id: 'desc' },
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return { items: await presentAds(tx, page.items), nextCursor: page.nextCursor };
      });
    },
  );

  r.post(
    '/:merchantId/ad-campaigns',
    {
      schema: {
        tags,
        summary: 'Creates a draft; launch it with …/activate',
        params: merchantParams,
        body: createAdCampaignInputSchema,
        response: { 201: adCampaignSchema },
      },
      preHandler,
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const ad = await withMerchantContext(app.db, merchantId, async (tx) => {
        const row = await createAd(tx, req, deps, {
          merchantId,
          input: req.body,
          userId: authOf(req).userId,
        });
        return oneAd(tx, merchantId, row.id);
      });
      return reply.status(201).send(ad);
    },
  );

  r.get(
    '/:merchantId/ad-campaigns/:adId',
    {
      schema: { tags, params: adParams, response: { 200: adCampaignSchema } },
      preHandler,
    },
    async (req) => {
      const { merchantId, adId } = req.params;
      return withMerchantContext(app.db, merchantId, (tx) => oneAd(tx, merchantId, adId));
    },
  );

  r.get(
    '/:merchantId/ad-campaigns/:adId/performance',
    {
      schema: {
        tags,
        summary: 'Day by day (Manila) views, taps, orders and spend',
        params: adParams,
        response: { 200: adPerformanceSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId, adId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) =>
        adPerformance(tx, await loadAd(tx, merchantId, adId)),
      );
    },
  );

  r.patch(
    '/:merchantId/ad-campaigns/:adId',
    {
      schema: {
        tags,
        summary: 'A draft can change anything; once launched, not the placement or a past start',
        params: adParams,
        body: updateAdCampaignInputSchema,
        response: { 200: adCampaignSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId, adId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        await updateAd(tx, req, deps, { merchantId, id: adId, input: req.body });
        return oneAd(tx, merchantId, adId);
      });
    },
  );

  const action = (path: string, summary: string, run: typeof activateAd) =>
    r.post(
      `/:merchantId/ad-campaigns/:adId/${path}`,
      {
        schema: { tags, summary, params: adParams, response: { 200: adCampaignSchema } },
        preHandler,
      },
      async (req) => {
        const { merchantId, adId } = req.params;
        return withMerchantContext(app.db, merchantId, async (tx) => {
          await run(tx, req, { merchantId, id: adId });
          return oneAd(tx, merchantId, adId);
        });
      },
    );
  action('activate', 'Launches a draft or resumes a paused ad', activateAd);
  action('pause', 'Pauses a running ad', pauseAd);
  action('end', 'Ends the ad for good', endAd);
}

/** The signed-in user, if any; ad views are counted either way. */
async function optionalUserId(req: FastifyRequest): Promise<string | null> {
  try {
    return (await authenticate(req)).userId;
  } catch {
    return null;
  }
}

/** /v1/ads — what customers see, and their views and taps. */
export async function adRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const secret = app.env.JWT_ACCESS_SECRET;

  r.get(
    '/',
    {
      schema: {
        tags,
        summary: 'Ads for this spot and placement, from stores that deliver here',
        querystring: publicAdsQuerySchema,
        response: { 200: publicAdListSchema },
      },
    },
    async (req) => ({ items: await serveAds(app.db, secret, req.query) }),
  );

  r.post(
    '/impressions',
    {
      schema: {
        tags,
        summary: 'Ads the customer saw (free; each served ad counts once)',
        body: adImpressionsInputSchema,
      },
    },
    async (req, reply) => {
      await recordImpressions(app.db, secret, await optionalUserId(req), req.body.tokens);
      return reply.status(204).send();
    },
  );

  r.post(
    '/taps',
    {
      schema: {
        tags,
        summary: 'A tap on an ad; returns the store to open',
        body: adTapInputSchema,
        response: { 200: adTapResultSchema },
      },
      preHandler: requireAuth,
    },
    async (req) => recordTap(app.db, secret, authOf(req).userId, req.body.token),
  );
}

/** /v1/admin/ad-campaigns. Mounted inside adminRoutes; takedowns are audit-logged. */
export async function adminAdRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const adminTags = ['admin-ads'];

  r.get(
    '/ad-campaigns',
    {
      schema: {
        tags: adminTags,
        querystring: adminAdCampaignsQuerySchema,
        response: { 200: cursorPageSchema(adCampaignSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, merchantId } = req.query;
      const rows = await app.db.adCampaign.findMany({
        where: { ...(merchantId ? { merchantId } : {}), ...adStatusWhere(status) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return { items: await presentAds(app.db, page.items), nextCursor: page.nextCursor };
    },
  );

  r.post(
    '/ad-campaigns/:id/stop',
    {
      schema: {
        tags: adminTags,
        summary: 'Takes an ad down; the note is shown to the store',
        params: idParamsSchema,
        body: adminStopAdInputSchema,
        response: { 200: adCampaignSchema },
      },
    },
    async (req) =>
      app.db.$transaction(async (tx) => {
        const ad = await stopAdByAdmin(tx, req, { id: req.params.id, note: req.body.note });
        const [out] = await presentAds(tx, [ad]);
        return out;
      }),
  );
}
