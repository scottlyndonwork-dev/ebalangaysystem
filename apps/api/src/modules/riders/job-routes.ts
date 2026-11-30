import multipart from '@fastify/multipart';
import {
  deliveryParamsSchema,
  legActionInputSchema,
  legParamsSchema,
  MAX_IMAGE_BYTES,
  riderActiveJobsSchema,
  riderJobSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import {
  activeJobs,
  arriveLeg,
  deliverLeg,
  failLeg,
  type JobActionDeps,
  pickupLeg,
  type ProofForm,
  riderJob,
} from '../dispatch/job-actions.js';

const MAX_FIELDS = 10;

/** Text fields + the `photo` file part; other file parts are drained and ignored. */
async function readProofForm(req: FastifyRequest): Promise<ProofForm> {
  if (!req.isMultipart()) {
    throw new AppError('VALIDATION_FAILED', 'Send the form as multipart/form-data');
  }
  const fields: Record<string, string> = {};
  let photo: Buffer | null = null;
  for await (const part of req.parts()) {
    if (part.type === 'file') {
      const buf = await part.toBuffer();
      if (part.fieldname === 'photo') photo = buf;
    } else if (typeof part.value === 'string') {
      fields[part.fieldname] = part.value;
    }
  }
  return { fields, photo };
}

/**
 * /v1/rider/deliveries — the rider's jobs and the actions on each stop. Arrive and pickup take
 * JSON; deliver and fail are multipart (photo proof).
 */
export async function riderJobRoutes(app: FastifyInstance): Promise<void> {
  await app.register(multipart, {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: MAX_FIELDS, parts: MAX_FIELDS + 1 },
  });
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['rider-jobs'];
  const riderOnly = requireRole('rider');
  const deps: JobActionDeps = {
    db: app.db,
    storage: app.storage,
    encryptionKey: app.env.DATA_ENCRYPTION_KEY,
  };
  const job = { 200: riderJobSchema };

  r.get(
    '/active',
    { schema: { tags, response: { 200: riderActiveJobsSchema } }, preHandler: riderOnly },
    async (req) => ({ jobs: await activeJobs(app.db, authOf(req).userId) }),
  );

  r.get(
    '/:deliveryId',
    { schema: { tags, params: deliveryParamsSchema, response: job }, preHandler: riderOnly },
    async (req) => riderJob(app.db, authOf(req).userId, req.params.deliveryId),
  );

  r.post(
    '/:deliveryId/legs/:legId/arrive',
    {
      schema: { tags, params: legParamsSchema, body: legActionInputSchema, response: job },
      preHandler: riderOnly,
    },
    async (req) => arriveLeg(deps, authOf(req).userId, req.params.deliveryId, req.params.legId),
  );

  r.post(
    '/:deliveryId/legs/:legId/pickup',
    {
      schema: { tags, params: legParamsSchema, body: legActionInputSchema, response: job },
      preHandler: riderOnly,
    },
    async (req) => pickupLeg(deps, authOf(req).userId, req.params.deliveryId, req.params.legId),
  );

  r.post(
    '/:deliveryId/legs/:legId/deliver',
    { schema: { tags, params: legParamsSchema, response: job }, preHandler: riderOnly },
    async (req) => {
      const form = await readProofForm(req);
      return deliverLeg(deps, authOf(req).userId, req.params.deliveryId, req.params.legId, form);
    },
  );

  r.post(
    '/:deliveryId/legs/:legId/fail',
    { schema: { tags, params: legParamsSchema, response: job }, preHandler: riderOnly },
    async (req) => {
      const form = await readProofForm(req);
      return failLeg(deps, authOf(req).userId, req.params.deliveryId, req.params.legId, form);
    },
  );
}
