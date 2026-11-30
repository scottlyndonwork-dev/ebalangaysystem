import {
  createIncidentInputSchema,
  riderIncidentSchema,
  safetyOkInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import { riderOf } from '../dispatch/offers.js';
import { reportIncident } from './incidents.js';
import { answerWellness } from './wellness.js';

/** /v1/rider — wellness answers and incident reports. */
export async function riderSafetyRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['rider-safety'];
  const riderOnly = requireRole('rider');

  r.post(
    '/safety/ok',
    { schema: { tags, body: safetyOkInputSchema }, preHandler: riderOnly },
    async (req, reply) => {
      const { id: riderId } = await riderOf(app.db, authOf(req).userId);
      await answerWellness(app, riderId, req.body.deliveryId);
      return reply.code(204).send();
    },
  );

  r.post(
    '/incidents',
    {
      schema: { tags, body: createIncidentInputSchema, response: { 201: riderIncidentSchema } },
      preHandler: riderOnly,
    },
    async (req, reply) => {
      const { id: riderId } = await riderOf(app.db, authOf(req).userId);
      return reply.code(201).send(await reportIncident(app.db, riderId, req.body));
    },
  );
}
