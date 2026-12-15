import {
  createTicketInputSchema,
  cursorPageSchema,
  idParamsSchema,
  listTicketsQuerySchema,
  replyTicketInputSchema,
  ticketMessageSchema,
  ticketMessagesQuerySchema,
  ticketSchema,
  uploadedPhotoSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../lib/errors.js';
import { registerPhotoUpload, storeUserPhoto } from '../../lib/upload.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import {
  attachmentPrefix,
  createTicket,
  replyAsRequester,
  ticketInclude,
  toMessage,
  toTicket,
} from './service.js';

/** /v1/support — tickets of the signed-in customer, rider or store staff member. */
export async function supportRoutes(app: FastifyInstance): Promise<void> {
  await registerPhotoUpload(app);
  const r = app.withTypeProvider<ZodTypeProvider>();
  app.addHook('preHandler', requireAuth);
  const tags = ['support'];

  const ownTicket = async (userId: string, id: string) => {
    const t = await app.db.ticket.findUnique({ where: { id }, include: ticketInclude });
    if (t?.requesterId !== userId) throw new AppError('NOT_FOUND', 'Ticket not found');
    return t;
  };

  /** Evidence photo, kept private; send its fileKey with the ticket or reply. */
  r.post(
    '/attachments',
    { schema: { tags, response: { 201: uploadedPhotoSchema } } },
    async (req, reply) => {
      const prefix = attachmentPrefix(authOf(req).userId);
      return reply.status(201).send(await storeUserPhoto(app.storage, 'private', prefix, req));
    },
  );

  r.post(
    '/tickets',
    { schema: { tags, body: createTicketInputSchema, response: { 201: ticketSchema } } },
    async (req, reply) =>
      reply.status(201).send(toTicket(await createTicket(app, authOf(req), req.body))),
  );

  r.get(
    '/tickets',
    {
      schema: {
        tags,
        querystring: listTicketsQuerySchema,
        response: { 200: cursorPageSchema(ticketSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status } = req.query;
      const rows = await app.db.ticket.findMany({
        where: { requesterId: authOf(req).userId, ...(status ? { status } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: ticketInclude,
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toTicket), nextCursor: page.nextCursor };
    },
  );

  r.get(
    '/tickets/:id',
    { schema: { tags, params: idParamsSchema, response: { 200: ticketSchema } } },
    async (req) => toTicket(await ownTicket(authOf(req).userId, req.params.id)),
  );

  /** Newest first. */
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
      const t = await ownTicket(authOf(req).userId, req.params.id);
      const { cursor, limit } = req.query;
      const rows = await app.db.ticketMessage.findMany({
        where: { ticketId: t.id, internal: false },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return {
        items: await Promise.all(page.items.map((m) => toMessage(app.storage, m, false))),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.post(
    '/tickets/:id/messages',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: replyTicketInputSchema,
        response: { 201: ticketMessageSchema },
      },
    },
    async (req, reply) => {
      const m = await replyAsRequester(app, authOf(req), req.params.id, req.body);
      return reply.status(201).send(await toMessage(app.storage, m, false));
    },
  );
}
