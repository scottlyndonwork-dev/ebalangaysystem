import {
  codBlockInputSchema,
  cursorPageSchema,
  type CustomerTrust,
  customerTrustSchema,
  idParamsSchema,
  merchantTrustSchema,
  trustOverrideInputSchema,
  uuidCursorQuerySchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { Db, Tx } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { pageOf } from '../catalog/service.js';
import { effectiveTrustScore } from '../dispatch/ranking.js';
import { codLimitFor, countCustomerFailures, setCodBlock } from '../trust/cod.js';
import { loadTrustSettings } from '../trust/settings.js';

const tags = ['admin-trust'];

async function customerTrust(db: Db | Tx, userId: string): Promise<CustomerTrust> {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      trustScore: true,
      trustScoreOverride: true,
      trustScoreUpdatedAt: true,
      codBlockedAt: true,
      codBlockLiftedAt: true,
    },
  });
  if (!u) throw new AppError('NOT_FOUND', 'Customer not found');
  const s = await loadTrustSettings(db);
  const score = effectiveTrustScore(u.trustScore, u.trustScoreOverride);
  return {
    userId: u.id,
    trustScore: u.trustScore,
    trustScoreOverride: u.trustScoreOverride,
    effectiveTrustScore: score,
    trustScoreUpdatedAt: u.trustScoreUpdatedAt?.toISOString() ?? null,
    codBlockedAt: u.codBlockedAt?.toISOString() ?? null,
    codLimitCentavos: u.codBlockedAt ? 0 : codLimitFor(score, s),
    recentFailures: await countCustomerFailures(db, u.id, u.codBlockLiftedAt, s, new Date()),
  };
}

/** Trust Scores and cash blocks. Mounted inside adminRoutes; changes are audit-logged. */
export async function adminTrustRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/customers/cod-blocked',
    {
      schema: {
        tags,
        querystring: uuidCursorQuerySchema,
        response: { 200: cursorPageSchema(customerTrustSchema) },
      },
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rows = await app.db.user.findMany({
        where: { codBlockedAt: { not: null }, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: { id: true },
      });
      const page = pageOf(rows, limit);
      return {
        items: await Promise.all(page.items.map((u) => customerTrust(app.db, u.id))),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.get(
    '/customers/:id/trust',
    { schema: { tags, params: idParamsSchema, response: { 200: customerTrustSchema } } },
    async (req) => customerTrust(app.db, req.params.id),
  );

  r.patch(
    '/customers/:id/trust-score',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: trustOverrideInputSchema,
        response: { 200: customerTrustSchema },
      },
    },
    async (req) => {
      const { score, note } = req.body;
      return app.db.$transaction(async (tx) => {
        const before = await customerTrust(tx, req.params.id);
        await tx.user.update({
          where: { id: req.params.id },
          data: { trustScoreOverride: score },
        });
        await writeAudit(tx, req, {
          action: 'customer.trust_score.override',
          targetType: 'user',
          targetId: req.params.id,
          metadata: { from: before.trustScoreOverride, to: score, note },
        });
        return customerTrust(tx, req.params.id);
      });
    },
  );

  r.put(
    '/customers/:id/cod-block',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: codBlockInputSchema,
        response: { 200: customerTrustSchema },
      },
    },
    async (req) => {
      const { blocked, note } = req.body;
      return app.db.$transaction(async (tx) => {
        await customerTrust(tx, req.params.id);
        if (await setCodBlock(tx, req.params.id, blocked)) {
          await writeAudit(tx, req, {
            action: blocked ? 'customer.cod.block' : 'customer.cod.unblock',
            targetType: 'user',
            targetId: req.params.id,
            metadata: { note },
          });
        }
        return customerTrust(tx, req.params.id);
      });
    },
  );

  r.patch(
    '/merchants/:id/trust-score',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: trustOverrideInputSchema,
        response: { 200: merchantTrustSchema },
      },
    },
    async (req) => {
      const merchantId = req.params.id;
      const { score, note } = req.body;
      return app.db.$transaction(async (tx) => {
        const before = await tx.merchant.findUnique({
          where: { id: merchantId },
          select: { trustScoreOverride: true },
        });
        if (!before) throw new AppError('NOT_FOUND', 'Store not found');
        const m = await tx.merchant.update({
          where: { id: merchantId },
          data: { trustScoreOverride: score },
          select: { trustScore: true, trustScoreOverride: true },
        });
        await writeAudit(tx, req, {
          action: 'merchant.trust_score.override',
          targetType: 'merchant',
          targetId: merchantId,
          merchantId,
          metadata: { from: before.trustScoreOverride, to: score, note },
        });
        return {
          merchantId,
          ...m,
          effectiveTrustScore: effectiveTrustScore(m.trustScore, m.trustScoreOverride),
        };
      });
    },
  );
}
