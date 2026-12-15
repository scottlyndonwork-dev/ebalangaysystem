/**
 * Support tickets from customers, riders and stores. The requester's side and the admin side both
 * change a ticket under its row lock, so a reply and a status change can't overwrite each other.
 * While a ticket waits on the requester its resolution clock stands still.
 */
import { randomInt } from 'node:crypto';
import {
  type AdminTicket,
  type adminReplyTicketInputSchema,
  type createTicketInputSchema,
  isTerminalStatus,
  MerchantPermission,
  type replyTicketInputSchema,
  Rooms,
  SocketEvent,
  type Ticket,
  type TicketCategory,
  type TicketMessage,
  type TicketStatus,
  type UpdateTicketInput,
  type UserRole,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import type { Prisma, TicketMessage as MessageRow } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import type { Storage } from '../../lib/storage.js';
import { assertOwnUploads } from '../../lib/upload.js';
import type { AuthContext } from '../../plugins/auth.js';
import type { PushApp } from '../notifications/payload.js';
import { initialPriority, loadSupportSettings, slaTargets } from './settings.js';

interface Deps {
  db: Db;
  storage: Storage;
}

export const ticketInclude = {
  order: { select: { code: true } },
  requester: { select: { firstName: true, lastName: true } },
} satisfies Prisma.TicketInclude;
export type TicketRow = Prisma.TicketGetPayload<{ include: typeof ticketInclude }>;

export const FINISHED: TicketStatus[] = ['resolved', 'closed'];
export const attachmentPrefix = (userId: string) => `tickets/${userId}`;
const iso = (d: Date | null) => d?.toISOString() ?? null;

export const toTicket = (t: TicketRow): Ticket => ({
  id: t.id,
  code: t.code,
  orderId: t.orderId,
  orderCode: t.order?.code ?? null,
  category: t.category as TicketCategory,
  subject: t.subject,
  status: t.status,
  priority: t.priority,
  firstResponseDueAt: iso(t.firstResponseDueAt),
  firstRespondedAt: iso(t.firstRespondedAt),
  resolutionDueAt: iso(t.resolutionDueAt),
  resolvedAt: iso(t.resolvedAt),
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

export function isSlaBreached(
  t: Pick<
    TicketRow,
    'firstResponseDueAt' | 'firstRespondedAt' | 'resolutionDueAt' | 'resolvedAt' | 'waitingSince'
  >,
  now: Date,
): boolean {
  const late = (due: Date | null, at: Date) => due !== null && at > due;
  // Resolved without an answer: the resolution is the answer.
  const answered = t.firstRespondedAt ?? t.resolvedAt ?? now;
  const finished = t.resolvedAt ?? t.waitingSince ?? now;
  return late(t.firstResponseDueAt, answered) || late(t.resolutionDueAt, finished);
}

export const toAdminTicket = (t: TicketRow, now = new Date()): AdminTicket => ({
  ...toTicket(t),
  requesterId: t.requesterId,
  requesterRole: t.requesterRole,
  requesterName: `${t.requester.firstName} ${t.requester.lastName}`.trim(),
  assigneeId: t.assigneeId,
  slaBreached: isSlaBreached(t, now),
});

const STAFF: UserRole[] = ['admin', 'super_admin'];

export async function toMessage(
  storage: Storage,
  m: MessageRow,
  forAdmin: boolean,
): Promise<TicketMessage> {
  return {
    id: m.id,
    ticketId: m.ticketId,
    authorId: !forAdmin && STAFF.includes(m.authorRole) ? null : m.authorId,
    authorRole: m.authorRole,
    body: m.body,
    attachmentUrls: await Promise.all(
      m.attachmentUrls.map(async (k) => (await storage.presignDownload(k, 300)).url),
    ),
    internal: m.internal,
    createdAt: m.createdAt.toISOString(),
  };
}

const ticketCode = () =>
  `TK-${randomInt(0, 36 ** 7)
    .toString(36)
    .toUpperCase()
    .padStart(7, '0')}`;

/** The app the caller uses decides which side they are on. */
function requesterRole(auth: AuthContext): UserRole {
  if (auth.app === 'customer') return 'customer';
  if (auth.app === 'rider' && auth.roles.includes('rider')) return 'rider';
  if (auth.app === 'merchant' || auth.app === 'merchant-web') {
    return auth.roles.includes('merchant_owner') ? 'merchant_owner' : 'merchant_staff';
  }
  throw new AppError('FORBIDDEN', 'Not allowed');
}
const appOf = (role: UserRole): PushApp =>
  role === 'customer' || role === 'rider' ? role : 'merchant';

/** The order must be the caller's: bought, delivered, or sold by a store they handle orders for. */
async function attachableOrder(db: Db, auth: AuthContext, role: UserRole, orderId: string) {
  const o = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      customerId: true,
      merchantId: true,
      rider: { select: { userId: true } },
    },
  });
  let allowed = false;
  if (o && role === 'customer') allowed = o.customerId === auth.userId;
  else if (o && role === 'rider') allowed = o.rider?.userId === auth.userId;
  else if (o) {
    const staff = await db.merchantStaff.findUnique({
      where: { merchantId_userId: { merchantId: o.merchantId, userId: auth.userId } },
      select: { isActive: true, rolePreset: true, permissions: true },
    });
    allowed =
      !!staff?.isActive &&
      (staff.rolePreset === 'owner' ||
        staff.permissions.includes(MerchantPermission.ORDERS_MANAGE));
  }
  if (!o || !allowed) throw new AppError('NOT_FOUND', 'Order not found');
  return o;
}

async function announce(
  tx: Tx,
  t: TicketRow,
  push?: { key: 'ticketReply' | 'ticketResolved'; text?: string; dedupeKey: string },
): Promise<void> {
  await writeEvent(tx, {
    event: SocketEvent.TICKET_UPDATED,
    aggregateType: 'ticket',
    aggregateId: t.id,
    // Tickets have no version column; updated_at in seconds orders the events.
    version: Math.floor(t.updatedAt.getTime() / 1000),
    data: { status: t.status },
    rooms: [Rooms.user(t.requesterId), Rooms.admin()],
    ...(push
      ? {
          push: {
            userIds: [t.requesterId],
            titleKey: `notifications:${push.key}.title`,
            bodyKey: `notifications:${push.key}.body`,
            params: { code: t.code, ...(push.text ? { text: push.text.slice(0, 120) } : {}) },
            category: 'support',
            app: appOf(t.requesterRole),
            dedupeKey: push.dedupeKey,
          },
        }
      : {}),
  });
}

async function lockTicket(tx: Tx, id: string, requesterId?: string): Promise<TicketRow> {
  await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.ticket.findUnique({ where: { id }, include: ticketInclude });
  if (!t || (requesterId && t.requesterId !== requesterId)) {
    throw new AppError('NOT_FOUND', 'Ticket not found');
  }
  return t;
}

/** Column changes for a new status; `data` keeps the clock columns consistent with it. */
export function statusChange(
  t: Pick<TicketRow, 'status' | 'waitingSince' | 'resolutionDueAt' | 'resolvedAt'>,
  to: TicketStatus,
  now: Date,
): Prisma.TicketUncheckedUpdateInput {
  const data: Prisma.TicketUncheckedUpdateInput = { status: to };
  if (t.waitingSince && to !== 'awaiting_customer') {
    data.waitingSince = null;
    if (t.resolutionDueAt) {
      const waited = now.getTime() - t.waitingSince.getTime();
      data.resolutionDueAt = new Date(t.resolutionDueAt.getTime() + waited);
    }
  }
  if (to === 'awaiting_customer' && !t.waitingSince) data.waitingSince = now;
  if (!FINISHED.includes(to)) data.resolvedAt = null;
  else if (!t.resolvedAt) data.resolvedAt = now;
  return data;
}

export async function createTicket(
  deps: Deps,
  auth: AuthContext,
  input: z.output<typeof createTicketInputSchema>,
  now = new Date(),
): Promise<TicketRow> {
  const role = requesterRole(auth);
  const order = input.orderId ? await attachableOrder(deps.db, auth, role, input.orderId) : null;
  await assertOwnUploads(
    deps.storage,
    'private',
    attachmentPrefix(auth.userId),
    input.attachmentFileKeys,
  );
  const s = await loadSupportSettings(deps.db);
  const priority = initialPriority(input.category, !!order && !isTerminalStatus(order.status));
  const sla = slaTargets(priority, s);

  return deps.db.$transaction(async (tx) => {
    // Before the user lock: a failing delivery takes the order first and the user second.
    if (order) {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id}::uuid FOR KEY SHARE`;
    }
    // One at a time per person, or the open-ticket limit could be raced past.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${auth.userId}::uuid FOR NO KEY UPDATE`;
    const open = await tx.ticket.count({
      where: { requesterId: auth.userId, status: { notIn: FINISHED } },
    });
    if (open >= s.supportMaxOpenTickets) {
      throw new AppError('CONFLICT', 'You have too many open tickets; reply to one of them', {
        max: s.supportMaxOpenTickets,
      });
    }
    const t = await tx.ticket.create({
      data: {
        code: ticketCode(),
        requesterId: auth.userId,
        requesterRole: role,
        orderId: order?.id ?? null,
        category: input.category,
        subject: input.subject,
        priority,
        firstResponseDueAt: new Date(now.getTime() + sla.firstResponseMs),
        resolutionDueAt: new Date(now.getTime() + sla.resolutionMs),
        createdAt: now,
        messages: {
          create: {
            authorId: auth.userId,
            authorRole: role,
            body: input.body,
            attachmentUrls: input.attachmentFileKeys,
            createdAt: now,
          },
        },
      },
      include: ticketInclude,
    });
    await announce(tx, t);
    return t;
  });
}

export async function replyAsRequester(
  deps: Deps,
  auth: AuthContext,
  ticketId: string,
  input: z.output<typeof replyTicketInputSchema>,
  now = new Date(),
): Promise<MessageRow> {
  await assertOwnUploads(
    deps.storage,
    'private',
    attachmentPrefix(auth.userId),
    input.attachmentFileKeys,
  );
  const s = await loadSupportSettings(deps.db);
  return deps.db.$transaction(async (tx) => {
    const t = await lockTicket(tx, ticketId, auth.userId);
    const reopenUntil = (t.resolvedAt?.getTime() ?? 0) + s.supportReopenDays * 86_400_000;
    if (t.status === 'closed' || (t.status === 'resolved' && now.getTime() > reopenUntil)) {
      throw new AppError('CONFLICT', 'This ticket is closed; open a new one');
    }
    const m = await tx.ticketMessage.create({
      data: {
        ticketId,
        authorId: auth.userId,
        authorRole: t.requesterRole,
        body: input.body,
        attachmentUrls: input.attachmentFileKeys,
        createdAt: now,
      },
    });
    const back = t.status === 'awaiting_customer' || t.status === 'resolved';
    const change = back ? statusChange(t, t.firstRespondedAt ? 'in_progress' : 'open', now) : {};
    if (t.status === 'resolved') {
      // Reopened: a fresh resolution target, since the old one may be long past.
      const { resolutionMs } = slaTargets(t.priority, s);
      change.resolutionDueAt = new Date(now.getTime() + resolutionMs);
    }
    const updated = await tx.ticket.update({
      where: { id: ticketId },
      data: { ...change, updatedAt: now },
      include: ticketInclude,
    });
    await announce(tx, updated);
    return m;
  });
}

export async function replyAsAdmin(
  deps: Deps,
  admin: AuthContext,
  ticketId: string,
  input: z.output<typeof adminReplyTicketInputSchema>,
  now = new Date(),
): Promise<MessageRow> {
  await assertOwnUploads(
    deps.storage,
    'private',
    attachmentPrefix(admin.userId),
    input.attachmentFileKeys,
  );
  return deps.db.$transaction(async (tx) => {
    const t = await lockTicket(tx, ticketId);
    if (t.status === 'closed' && !input.internal) {
      throw new AppError('CONFLICT', 'This ticket is closed');
    }
    const m = await tx.ticketMessage.create({
      data: {
        ticketId,
        authorId: admin.userId,
        authorRole: admin.roles.includes('super_admin') ? 'super_admin' : 'admin',
        body: input.body,
        attachmentUrls: input.attachmentFileKeys,
        internal: input.internal,
        createdAt: now,
      },
    });
    if (input.internal) return m;

    const to = input.awaitCustomer
      ? 'awaiting_customer'
      : t.status === 'open'
        ? 'in_progress'
        : t.status;
    const updated = await tx.ticket.update({
      where: { id: ticketId },
      data: {
        ...(to === t.status ? {} : statusChange(t, to, now)),
        firstRespondedAt: t.firstRespondedAt ?? now,
        // Whoever answers first takes the ticket.
        assigneeId: t.assigneeId ?? admin.userId,
        updatedAt: now,
      },
      include: ticketInclude,
    });
    await announce(tx, updated, {
      key: 'ticketReply',
      text: input.body,
      dedupeKey: `ticket-message:${m.id}`,
    });
    return m;
  });
}

export async function updateTicket(
  tx: Tx,
  ticketId: string,
  input: UpdateTicketInput,
  now = new Date(),
): Promise<{ before: TicketRow; after: TicketRow }> {
  const before = await lockTicket(tx, ticketId);
  let data: Prisma.TicketUncheckedUpdateInput = {};
  if (input.status && input.status !== before.status)
    data = statusChange(before, input.status, now);
  if (input.assigneeId !== undefined) {
    if (input.assigneeId) {
      const u = await tx.user.findUnique({
        where: { id: input.assigneeId },
        select: { roles: true, status: true },
      });
      if (u?.status !== 'active' || !u.roles.some((r) => STAFF.includes(r))) {
        throw new AppError('VALIDATION_FAILED', 'Assign the ticket to an admin', {
          field: 'assigneeId',
        });
      }
    }
    data.assigneeId = input.assigneeId;
  }
  if (input.priority && input.priority !== before.priority) {
    // Move both targets by the difference, which keeps any time spent waiting.
    const s = await loadSupportSettings(tx);
    const from = slaTargets(before.priority, s);
    const to = slaTargets(input.priority, s);
    const due = (data.resolutionDueAt as Date | undefined) ?? before.resolutionDueAt;
    data.priority = input.priority;
    if (due) {
      data.resolutionDueAt = new Date(due.getTime() + to.resolutionMs - from.resolutionMs);
    }
    if (before.firstResponseDueAt && !before.firstRespondedAt) {
      data.firstResponseDueAt = new Date(
        before.firstResponseDueAt.getTime() + to.firstResponseMs - from.firstResponseMs,
      );
    }
  }
  const after = await tx.ticket.update({
    where: { id: ticketId },
    data: { ...data, updatedAt: now },
    include: ticketInclude,
  });
  const resolved = after.status === 'resolved' && before.status !== 'resolved';
  await announce(
    tx,
    after,
    resolved
      ? { key: 'ticketResolved', dedupeKey: `ticket:${after.id}:resolved:${now.getTime()}` }
      : undefined,
  );
  return { before, after };
}

/** Unfinished tickets past a target; waiting on the requester stops only the resolution clock. */
export const overdueWhere = (now: Date): Prisma.TicketWhereInput => ({
  status: { notIn: FINISHED },
  OR: [
    { firstRespondedAt: null, firstResponseDueAt: { lt: now } },
    { waitingSince: null, resolutionDueAt: { lt: now } },
  ],
});
