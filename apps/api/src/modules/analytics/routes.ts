import {
  analyticsExportQuerySchema,
  analyticsQuerySchema,
  merchantAnalyticsSchema,
  priceComparisonQuerySchema,
  priceComparisonSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { requireMerchantPermission } from '../../plugins/auth.js';
import { analyticsCsv, analyticsPdf, exportFilename } from './export.js';
import { priceComparison } from './price-comparison.js';
import { merchantAnalytics } from './service.js';

const tags = ['analytics'];
const params = z.object({ merchantId: z.uuid() });
const canView = requireMerchantPermission('analytics.view');

/** /v1/merchants/:merchantId/analytics/... */
export async function merchantAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** The dashboard for a range of Manila days (last 30 when none), with the period before it. */
  r.get(
    '/:merchantId/analytics',
    {
      schema: {
        tags,
        params,
        querystring: analyticsQuerySchema,
        response: { 200: merchantAnalyticsSchema },
      },
      preHandler: canView,
    },
    async (req) => {
      const { merchantId } = req.params;
      return withMerchantContext(app.db, merchantId, (tx) =>
        merchantAnalytics(tx, merchantId, req.query),
      );
    },
  );

  /** The same numbers as a CSV or PDF file. */
  r.get(
    '/:merchantId/analytics/export',
    {
      schema: { tags, params, querystring: analyticsExportQuerySchema },
      preHandler: canView,
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const { format, ...query } = req.query;
      const { data, store } = await withMerchantContext(app.db, merchantId, async (tx) => ({
        data: await merchantAnalytics(tx, merchantId, query),
        store: await tx.merchant.findUniqueOrThrow({
          where: { id: merchantId },
          select: { name: true },
        }),
      }));
      const file = format === 'pdf' ? await analyticsPdf(data, store) : analyticsCsv(data);
      return reply
        .header('content-type', format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${exportFilename(data, format)}"`)
        .header('cache-control', 'no-store')
        .send(file);
    },
  );

  /** Anonymous min/median/max of similar items at other stores in the same city. */
  r.get(
    '/:merchantId/analytics/price-comparison',
    {
      schema: {
        tags,
        params,
        querystring: priceComparisonQuerySchema,
        response: { 200: priceComparisonSchema },
      },
      preHandler: canView,
    },
    async (req) => priceComparison(app.db, req.params.merchantId, req.query.productIds),
  );
}
