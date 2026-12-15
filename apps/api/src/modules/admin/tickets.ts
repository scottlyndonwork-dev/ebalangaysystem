import {
  adminReplyTicketInputSchema,
  adminTicketSchema,
  adminTicketsQuerySchema,
  cursorPageSchema,
  idParamsSchema,
  ticketMessageSchema,
  ticketMessagesQuerySchema,
  updateTicketInputSchema,
  uploadedPhotoSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { registerPhotoUpload, storeUserPhoto } from '../../lib/upload.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import {
  attachmentPrefix,
  overdueWhere,
  replyAsAdmin,
  ticketInclude,
  toAdminTicket,
  toMessage,
  updateTicket,
} from '../support/service.js';

const tags = ['admin-tickets'];

/** The support desk. Mounted inside adminRoutes; status, priority and assignee are audit-logged. */
export async function adminTicketRoutes(app: FastifyInstance): Promise<void> {
  await registerPhotoUpload(app);
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/tickets',
    {
      schema: {
        tags,
        querystring: adminTicketsQuerySchema,
        response: { 200: cursorPageSchema(adminTicketSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, unassigned, overdue, ...filters } = req.query;
      const now = new Date();
      const rows = await app.db.ticket.findMany({
        where: {
          AND: [
            filters,
            ...(unassigned ? [{ assigneeId: null }] : []),
            ...(overdue ? [overdueWhere(now)] : []),
          ],
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: ticketInclude,
      });
      const page = pageOf(rows, limit);
      return {
        items: page.items.map((t) => toAdminTicket(t, now)),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.get(
    '/tickets/:id',
    { schema: { tags, params: idParamsSchema, response: { 200: adminTicketSchema } } },
    async (req) => {
      const t = await app.db.ticket.findUnique({
        where: { id: req.params.id },
        include: ticketInclude,
      });
      if (!t) throw new AppError('NOT_FOUND', 'Ticket not found');
      return toAdminTicket(t);
    },
  );

  r.patch(
    '/tickets/:id',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: updateTicketInputSchema,
        response: { 200: adminTicketSchema },
      },
    },
    async (req) =>
      app.db.$transaction(async (tx) => {
        const { before, after } = await updateTicket(tx, req.params.id, req.body);
        const pick = (t: typeof before) => ({
          status: t.status,
          priority: t.priority,
          assigneeId: t.assigneeId,
        });
        await writeAudit(tx, req, {
          action: 'ticket.update',
          targetType: 'ticket',
          targetId: after.id,
          metadata: { from: pick(before), to: pick(after) },
        });
        return toAdminTicket(after);
      }),
  );

  /** Newest first, internal notes included. */
  r.get(
    '/tickets/:id/messages',
    {
      schema: {
        tags,
        params: idParamsSchema,
        querystring: ticketMessagesQuerySchema,
        response: { 200: cursorPageSchema(ticketMessageSchema) },
      },
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rows = await app.db.ticketMessage.findMany({
        where: { ticketId: req.params.id },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return {
        items: await Promise.all(page.items.map((m) => toMessage(app.storage, m, true))),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.post(
    '/tickets/attachments',
    { schema: { tags, response: { 201: uploadedPhotoSchema } } },
    async (req, reply) => {
      const prefix = attachmentPrefix(authOf(req).userId);
      return reply.status(201).send(await storeUserPhoto(app.storage, 'private', prefix, req));
    },
  );

  r.post(
    '/tickets/:id/messages',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: adminReplyTicketInputSchema,
        response: { 201: ticketMessageSchema },
      },
    },
    async (req, reply) => {
      const m = await replyAsAdmin(app, authOf(req), req.params.id, req.body);
      return reply.status(201).send(await toMessage(app.storage, m, true));
    },
  );
}
