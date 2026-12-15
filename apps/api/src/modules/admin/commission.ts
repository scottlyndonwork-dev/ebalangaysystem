import {
  businessTypeSchema,
  commissionOverviewSchema,
  commissionRuleSchema,
  merchantProfileSchema,
  setCommissionRuleInputSchema,
  setMerchantCommissionInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { profileInclude, toProfile } from '../merchants/service.js';
import { loadPricingSettings } from '../pricing/settings.js';

const tags = ['admin-commission'];
const ruleParams = z.object({ businessType: businessTypeSchema });

/** Commission rates. Mounted inside adminRoutes; every change is audit-logged. */
export async function adminCommissionRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/commission',
    { schema: { tags, response: { 200: commissionOverviewSchema } } },
    async () => {
      const settings = await loadPricingSettings(app.db);
      const rules = await app.db.commissionRule.findMany({ orderBy: { businessType: 'asc' } });
      return {
        defaultCommissionBps: settings.defaultCommissionBps,
        posCommissionBps: settings.posCommissionBps,
        rules: rules.map((x) => ({ ...x, updatedAt: x.updatedAt.toISOString() })),
      };
    },
  );

  r.put(
    '/commission/rules/:businessType',
    {
      schema: {
        tags,
        params: ruleParams,
        body: setCommissionRuleInputSchema,
        response: { 200: commissionRuleSchema },
      },
    },
    async (req) => {
      const { businessType } = req.params;
      const { commissionBps } = req.body;
      const updatedById = req.auth?.userId ?? null;
      const rule = await app.db.$transaction(async (tx) => {
        const before = await tx.commissionRule.findUnique({ where: { businessType } });
        const saved = await tx.commissionRule.upsert({
          where: { businessType },
          update: { commissionBps, updatedById },
          create: { businessType, commissionBps, updatedById },
        });
        await writeAudit(tx, req, {
          action: 'commission.rule.set',
          targetType: 'commission_rule',
          targetId: businessType,
          metadata: { from: before?.commissionBps ?? null, to: commissionBps },
        });
        return saved;
      });
      return { ...rule, updatedAt: rule.updatedAt.toISOString() };
    },
  );

  /** Back to the platform default for this store type. */
  r.delete(
    '/commission/rules/:businessType',
    { schema: { tags, params: ruleParams, response: { 204: z.null() } } },
    async (req, reply) => {
      const { businessType } = req.params;
      await app.db.$transaction(async (tx) => {
        const before = await tx.commissionRule.findUnique({ where: { businessType } });
        const gone = await tx.commissionRule.deleteMany({ where: { businessType } });
        if (!before || gone.count === 0) throw new AppError('NOT_FOUND', 'Rule not found');
        await writeAudit(tx, req, {
          action: 'commission.rule.delete',
          targetType: 'commission_rule',
          targetId: businessType,
          metadata: { from: before.commissionBps },
        });
      });
      return reply.code(204).send(null);
    },
  );

  r.put(
    '/merchants/:merchantId/commission',
    {
      schema: {
        tags,
        params: z.object({ merchantId: z.uuid() }),
        body: setMerchantCommissionInputSchema,
        response: { 200: merchantProfileSchema },
      },
    },
    async (req) => {
      const { merchantId } = req.params;
      const { commissionBps } = req.body;
      const m = await app.db.$transaction(async (tx) => {
        const before = await tx.merchant.findUnique({
          where: { id: merchantId },
          select: { commissionBps: true },
        });
        if (!before) throw new AppError('NOT_FOUND', 'Store not found');
        const saved = await tx.merchant.update({
          where: { id: merchantId },
          data: { commissionBps, version: { increment: 1 } },
          include: profileInclude(),
        });
        await writeAudit(tx, req, {
          action: 'merchant.commission.set',
          targetType: 'merchant',
          targetId: merchantId,
          merchantId,
          metadata: { from: before.commissionBps, to: commissionBps },
        });
        return saved;
      });
      return toProfile(m);
    },
  );
}
