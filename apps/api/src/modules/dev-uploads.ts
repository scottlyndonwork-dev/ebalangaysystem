import { MAX_DOCUMENT_BYTES } from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MemoryStorage } from '../lib/storage.js';
import type { ZodTypeProvider } from '../lib/zod-provider.js';

/**
 * Stands in for R2 on a developer's machine, so browsers can upload. Registered only when storage
 * is in memory, which production refuses to start with.
 */
export async function devUploadRoutes(
  app: FastifyInstance,
  { storage }: { storage: MemoryStorage },
): Promise<void> {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  app.withTypeProvider<ZodTypeProvider>().put(
    '/:bucket/*',
    {
      bodyLimit: MAX_DOCUMENT_BYTES,
      schema: {
        hide: true,
        params: z.object({ bucket: z.enum(['private', 'public']), '*': z.string().min(1) }),
      },
    },
    async (req, reply) => {
      const contentType = req.headers['content-type'] ?? 'application/octet-stream';
      await storage.put(req.params.bucket, req.params['*'], req.body as Buffer, contentType);
      return reply.status(204).send();
    },
  );
}
