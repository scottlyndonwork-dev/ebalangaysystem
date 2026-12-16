import {
  badgeProgressSchema,
  cancellationProtectionSchema,
  chooseMerchantPlanInputSchema,
  cursorPageSchema,
  MERCHANT_PLANS,
  merchantPlanStateSchema,
  merchantProfileSchema,
  setStoreTagsInputSchema,
  staffActivityQuerySchema,
  staffActivitySchema,
} from '@ebalangay/shared';
import { storeChanged } from '../catalog/events.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Tx, withMerchantContext } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { merchantAccessOf, requireMerchantPermission } from '../../plugins/auth.js';
import { loadPricingSettings } from '../pricing/settings.js';
import { choosePlan, currentPlan } from './plan.js';
import { profileInclude, toProfile } from './service.js';
import { badgeProgress } from './verified-badge.js';

const params = z.object({ merchantId: z.uuid() });

const isPlatform = (role: string | null) => role === null || /admin|system/.test(role);

/** /v1/merchants/:merchantId/{tags,plan,badge,protection,activity}. */
export async function extrasRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['merchant'];

  r.put(
    '/:merchantId/tags',
    {
      schema: {
        tags,
        params,
        body: setStoreTagsInputSchema,
        response: { 200: merchantProfileSchema },
      },
      preHandler: requireMerchantPermission('settings.edit'),
    },
    async (req) => {
      const { merchantId } = req.params;
      const slugs = [...new Set(req.body.slugs)];
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const found = await tx.storeTag.findMany({ where: { slug: { in: slugs } } });
        if (found.length !== slugs.length) {
          throw new AppError('VALIDATION_FAILED', 'One of these tags does not exist');
        }
        await tx.merchantTag.deleteMany({ where: { merchantId } });
        await tx.merchantTag.createMany({
          data: found.map((t) => ({ merchantId, tagId: t.id })),
        });
        await writeAudit(tx, req, {
          action: 'merchant.tags.update',
          targetType: 'merchant',
          targetId: merchantId,
          merchantId,
          metadata: { slugs },
        });
        await storeChanged(tx, merchantId);
        const m = await tx.merchant.findUniqueOrThrow({
          where: { id: merchantId },
          include: profileInclude(),
        });
        return toProfile(m);
      });
    },
  );

  // ------------------------------------------------------------ plan
  const planState = async (tx: Tx, merchantId: string) => ({
    plans: [...MERCHANT_PLANS],
    current: await currentPlan(tx, merchantId),
  });

  r.get(
    '/:merchantId/plan',
    {
      schema: { tags, params, response: { 200: merchantPlanStateSchema } },
      preHandler: requireMerchantPermission('settings.edit'),
    },
    async (req) =>
      withMerchantContext(app.db, req.params.merchantId, (tx) =>
        planState(tx, req.params.merchantId),
      ),
  );

  r.put(
    '/:merchantId/plan',
    {
      schema: {
        tags,
        params,
        body: chooseMerchantPlanInputSchema,
        response: { 200: merchantPlanStateSchema },
      },
      preHandler: requireMerchantPermission('settings.edit'),
    },
    async (req) => {
      const { merchantId } = req.params;
      if (!merchantAccessOf(req).isOwner) {
        throw new AppError('FORBIDDEN', 'Only owners can change the plan');
      }
      return withMerchantContext(app.db, merchantId, async (tx) => {
        await choosePlan(tx, merchantId, req.body.plan);
        await writeAudit(tx, req, {
          action: 'merchant.plan.choose',
          targetType: 'merchant',
          targetId: merchantId,
          merchantId,
          metadata: { plan: req.body.plan },
        });
        return planState(tx, merchantId);
      });
    },
  );

  // ------------------------------------------------------------ verified badge
  r.get(
    '/:merchantId/badge',
    {
      schema: { tags, params, response: { 200: badgeProgressSchema } },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const progress = await withMerchantContext(app.db, req.params.merchantId, (tx) =>
        badgeProgress(tx, req.params.merchantId),
      );
      if (!progress) throw new AppError('NOT_FOUND', 'Store not found');
      return progress;
    },
  );

  // ------------------------------------------------------------ cancellation protection
  r.get(
    '/:merchantId/protection',
    {
      schema: { tags, params, response: { 200: cancellationProtectionSchema } },
      preHandler: requireMerchantPermission(),
    },
    async () => ({ rateBps: (await loadPricingSettings(app.db)).cancellationProtectionBps }),
  );

  // ------------------------------------------------------------ staff activity
  r.get(
    '/:merchantId/activity',
    {
      schema: {
        tags: ['merchant-staff'],
        params,
        querystring: staffActivityQuerySchema,
        response: { 200: cursorPageSchema(staffActivitySchema) },
      },
      preHandler: requireMerchantPermission('staff.manage'),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, staffId } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const staff = await tx.merchantStaff.findMany({
          select: { id: true, userId: true, displayName: true },
        });
        const byUser = new Map(staff.map((s) => [s.userId, s]));
        const byId = new Map(staff.map((s) => [s.id, s]));
        const only = staffId ? byId.get(staffId) : undefined;
        if (staffId && !only) throw new AppError('NOT_FOUND', 'Staff member not found');
        // audit_logs has no row-level security: always filter by the store.
        const rows = await tx.auditLog.findMany({
          where: {
            merchantId,
            ...(only ? { actorUserId: only.userId } : {}),
            ...(cursor ? { id: { lt: cursor } } : {}),
          },
          select: {
            id: true,
            action: true,
            actorUserId: true,
            actorRole: true,
            targetType: true,
            targetId: true,
            createdAt: true,
          },
          orderBy: { id: 'desc' },
          take: limit + 1,
        });
        const page = rows.slice(0, limit);
        return {
          items: page.map((a) => {
            const actor = a.actorUserId ? byUser.get(a.actorUserId) : undefined;
            const target =
              a.targetType === 'merchant_staff' && a.targetId ? byId.get(a.targetId) : undefined;
            return {
              id: a.id,
              action: a.action,
              byPlatform: !actor && isPlatform(a.actorRole),
              staffId: actor?.id ?? null,
              actorName: actor?.displayName ?? null,
              targetName: target?.displayName ?? null,
              createdAt: a.createdAt.toISOString(),
            };
          }),
          nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
        };
      });
    },
  );
}
