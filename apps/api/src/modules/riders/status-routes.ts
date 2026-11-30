import { riderStatusResultSchema, setRiderStatusInputSchema } from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import { setRiderStatus } from './status.js';

/** /v1/rider/status — go online (start a shift) or offline. */
export async function riderStatusRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/',
    {
      schema: {
        tags: ['rider-status'],
        body: setRiderStatusInputSchema,
        response: { 200: riderStatusResultSchema },
      },
      preHandler: requireRole('rider'),
    },
    async (req) => setRiderStatus({ db: app.db, redis: app.redis }, authOf(req).userId, req.body),
  );
}
