import {
  createStoryInputSchema,
  cursorPageSchema,
  feedStorySchema,
  idParamsSchema,
  presignedUploadSchema,
  publicStorySchema,
  requestStoryVideoInputSchema,
  storyPageQuerySchema,
  storySchema,
  uploadedPhotoSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { objectKey } from '../../lib/storage.js';
import { registerPhotoUpload, storeUserPhoto } from '../../lib/upload.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth, requireMerchantPermission } from '../../plugins/auth.js';
import {
  createStory,
  followFeed,
  merchantStories,
  removeStory,
  storeStories,
  storyMediaPrefix,
  viewStory,
} from './service.js';

const tags = ['stories'];
const merchantParams = z.object({ merchantId: z.uuid() });

/** /v1/merchants/:merchantId/stories */
export async function merchantStoryRoutes(app: FastifyInstance): Promise<void> {
  await registerPhotoUpload(app);
  const r = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = requireMerchantPermission('promos.manage');

  r.post(
    '/:merchantId/stories/photo',
    {
      schema: { tags, params: merchantParams, response: { 201: uploadedPhotoSchema } },
      preHandler,
    },
    async (req, reply) => {
      const prefix = storyMediaPrefix(req.params.merchantId);
      return reply.status(201).send(await storeUserPhoto(app.storage, 'public', prefix, req));
    },
  );

  r.post(
    '/:merchantId/stories/video',
    {
      schema: {
        tags,
        summary: 'Signed upload for one video',
        params: merchantParams,
        body: requestStoryVideoInputSchema,
        response: { 200: presignedUploadSchema },
      },
      preHandler,
    },
    async (req) => {
      const up = await app.storage.presignUpload({
        bucket: 'public',
        key: objectKey(storyMediaPrefix(req.params.merchantId), 'mp4'),
        contentType: req.body.contentType,
        contentLength: req.body.sizeBytes,
      });
      return { ...up, fileKey: up.key, expiresAt: up.expiresAt.toISOString() };
    },
  );

  r.post(
    '/:merchantId/stories',
    {
      schema: {
        tags,
        params: merchantParams,
        body: createStoryInputSchema,
        response: { 201: storySchema },
      },
      preHandler,
    },
    async (req, reply) =>
      reply.status(201).send(await createStory(app, req, req.params.merchantId, req.body)),
  );

  r.get(
    '/:merchantId/stories',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: storyPageQuerySchema,
        response: { 200: cursorPageSchema(storySchema) },
      },
      preHandler,
    },
    async (req) => merchantStories(app.db, req.params.merchantId, req.query),
  );

  r.delete(
    '/:merchantId/stories/:storyId',
    {
      schema: {
        tags,
        params: merchantParams.extend({ storyId: z.uuid() }),
        response: { 204: z.null() },
      },
      preHandler,
    },
    async (req, reply) => {
      await removeStory(app, req, req.params.merchantId, req.params.storyId);
      return reply.status(204).send(null);
    },
  );
}

/** /v1/stores/:merchantId/stories (public) */
export async function storeStoryRoutes(app: FastifyInstance): Promise<void> {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/:merchantId/stories',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: storyPageQuerySchema,
        response: { 200: cursorPageSchema(publicStorySchema) },
      },
    },
    async (req) => storeStories(app.db, req.params.merchantId, req.query),
  );
}

/** /v1/stories/:id/view */
export async function storyRoutes(app: FastifyInstance): Promise<void> {
  app.withTypeProvider<ZodTypeProvider>().post(
    '/:id/view',
    {
      schema: { tags, params: idParamsSchema, response: { 204: z.null() } },
      preHandler: requireAuth,
    },
    async (req, reply) => {
      await viewStory(app.db, authOf(req).userId, req.params.id);
      return reply.status(204).send(null);
    },
  );
}

/** /v1/me/feed */
export async function feedRoutes(app: FastifyInstance): Promise<void> {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/feed',
    {
      schema: {
        tags,
        summary: 'Live stories of the stores the customer follows, newest first',
        querystring: storyPageQuerySchema,
        response: { 200: cursorPageSchema(feedStorySchema) },
      },
      preHandler: requireAuth,
    },
    async (req) => followFeed(app.db, authOf(req).userId, req.query),
  );
}
