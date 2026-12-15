import {
  createPointsEventInputSchema,
  cursorPageSchema,
  idParamsSchema,
  type PointsEvent,
  pointsEventQuerySchema,
  pointsEventSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { PointsEvent as PointsEventRow } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';

const tags = ['admin-points'];

const toEvent = (e: PointsEventRow): PointsEvent => ({
  id: e.id,
  title: e.title,
  multiplierBps: e.multiplierBps,
  merchantId: e.merchantId,
  startsAt: e.startsAt.toISOString(),
  endsAt: e.endsAt.toISOString(),
  isActive: e.isActive,
  createdAt: e.createdAt.toISOString(),
});

/** Double-points events. Mounted inside adminRoutes; every change is audit-logged. */
export async function adminPointsRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/points/events',
    {
      schema: {
        tags,
        querystring: pointsEventQuerySchema,
        response: { 200: cursorPageSchema(pointsEventSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, merchantId } = req.query;
      const rows = await app.db.pointsEvent.findMany({
        where: { ...(merchantId ? { merchantId } : {}), ...(cursor ? { id: { lt: cursor } } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toEvent),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/points/events',
    {
      schema: {
        tags,
        body: createPointsEventInputSchema,
        response: { 201: pointsEventSchema },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const event = await app.db.$transaction(async (tx) => {
        if (b.merchantId && !(await tx.merchant.count({ where: { id: b.merchantId } }))) {
          throw new AppError('NOT_FOUND', 'Store not found');
        }
        const created = await tx.pointsEvent.create({
          data: {
            title: b.title,
            multiplierBps: b.multiplierBps,
            merchantId: b.merchantId ?? null,
            startsAt: new Date(b.startsAt),
            endsAt: new Date(b.endsAt),
            createdById: req.auth?.userId ?? null,
          },
        });
        await writeAudit(tx, req, {
          action: 'points.event.create',
          targetType: 'points_event',
          targetId: created.id,
          merchantId: created.merchantId ?? undefined,
          metadata: {
            multiplierBps: b.multiplierBps,
            startsAt: b.startsAt,
            endsAt: b.endsAt,
          },
        });
        return created;
      });
      return reply.code(201).send(toEvent(event));
    },
  );

  /** Running: ends now (orders already placed keep their bonus). Not started: switched off. */
  r.post(
    '/points/events/:id/end',
    { schema: { tags, params: idParamsSchema, response: { 200: pointsEventSchema } } },
    async (req) => {
      const { id } = req.params;
      const now = new Date();
      const event = await app.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM points_events WHERE id = ${id}::uuid FOR UPDATE`;
        const e = await tx.pointsEvent.findUnique({ where: { id } });
        if (!e) throw new AppError('NOT_FOUND', 'Event not found');
        if (!e.isActive || e.endsAt <= now) throw new AppError('CONFLICT', 'The event is over');
        const saved = await tx.pointsEvent.update({
          where: { id },
          data: e.startsAt < now ? { endsAt: now } : { isActive: false },
        });
        await writeAudit(tx, req, {
          action: 'points.event.end',
          targetType: 'points_event',
          targetId: id,
          merchantId: e.merchantId ?? undefined,
          metadata: { started: e.startsAt < now },
        });
        return saved;
      });
      return toEvent(event);
    },
  );
}
