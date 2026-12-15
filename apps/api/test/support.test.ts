import type { AdminTicket, Ticket, TicketMessage, UploadedPhoto } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { replyAsRequester, updateTicket } from '../src/modules/support/service.js';
import { proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
const MIN = 60_000;

let admin = '';
let adminId = '';
const asAdmin = (method: 'get' | 'post' | 'patch', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.10').set(bearer(admin));
const open = (token: string, extra: object = {}) =>
  api()
    .post('/v1/support/tickets')
    .set(bearer(token))
    .send({ category: 'account', subject: 'Need help', body: 'Please help', ...extra });
const opened = async (token: string, extra: object = {}) =>
  (await open(token, extra).expect(201)).body as Ticket;
const reply = (token: string, id: string, body: object = { body: 'More info' }) =>
  api().post(`/v1/support/tickets/${id}/messages`).set(bearer(token)).send(body);
const minutesBetween = (a: string | Date, b: string | Date | null) =>
  (new Date(must(b)).getTime() - new Date(a).getTime()) / MIN;

beforeAll(async () => {
  ctx = await buildTestApp();
  adminId = (await fx.user(['admin'])).id;
  admin = fx.tokenFor(adminId, ['admin'], 'admin-web');
  await fx.zone();
});
afterAll(() => ctx.close());

describe('opening a ticket', () => {
  it('sets the priority and targets from the category and the order', async () => {
    const c = await fx.customer();
    const s = await fx.store();
    const normal = await opened(c.token);
    expect(normal).toMatchObject({ status: 'open', priority: 'normal', orderId: null });
    expect(minutesBetween(normal.createdAt, normal.firstResponseDueAt)).toBe(240);
    expect(minutesBetween(normal.createdAt, normal.resolutionDueAt)).toBe(2880);

    expect((await opened(c.token, { category: 'refund' })).priority).toBe('high');
    const live = await fx.pastOrder(s.merchantId, c.userId, { status: 'preparing' });
    const t = await opened(c.token, { category: 'order', orderId: live.id });
    expect(t).toMatchObject({ priority: 'high', orderCode: live.code });

    const event = must(await db().outboxEvent.findFirst({ where: { aggregateId: t.id } }));
    expect(event.rooms).toEqual([`user:${c.userId}`, 'admin']);
  });

  it('attaches an order only for its customer, its rider and the store’s order staff', async () => {
    const s = await fx.store();
    const rival = await fx.store();
    const c = await fx.customer();
    const stranger = await fx.customer();
    const r = await fx.rider();
    const otherRider = await fx.rider();
    const o = await fx.pastOrder(s.merchantId, c.userId, { riderId: r.riderId });
    const withOrder = { category: 'order', orderId: o.id };

    await api().get('/v1/support/tickets').expect(401);
    for (const token of [stranger.token, otherRider.token, rival.owner, s.kitchen]) {
      await open(token, withOrder).expect(404);
    }
    for (const [token, role] of [
      [c.token, 'customer'],
      [r.token, 'rider'],
      [s.owner, 'merchant_owner'],
    ] as const) {
      const t = await opened(token, withOrder);
      expect(must(await db().ticket.findUnique({ where: { id: t.id } })).requesterRole).toBe(role);
    }
  });

  it('limits open tickets per person, even when sent at once', async () => {
    const c = await fx.customer();
    const all = await Promise.all(Array.from({ length: 12 }, () => open(c.token)));
    expect(all.filter((r) => r.status === 201)).toHaveLength(10);
    expect(all.filter((r) => r.status === 409)).toHaveLength(2);
  });
});

describe('evidence', () => {
  it('is private, belongs to the uploader and is served by signed link', async () => {
    const c = await fx.customer();
    const other = await fx.customer();
    const up = (
      await api()
        .post('/v1/support/attachments')
        .set(bearer(c.token))
        .attach('file', await proofPhoto(), 'a.jpg')
        .expect(201)
    ).body as UploadedPhoto;
    expect(ctx.storage.objects.has(`private/${up.fileKey}`)).toBe(true);

    await open(other.token, { attachmentFileKeys: [up.fileKey] }).expect(400);
    const t = await opened(c.token, { attachmentFileKeys: [up.fileKey] });
    const res = await api()
      .get(`/v1/support/tickets/${t.id}/messages`)
      .set(bearer(c.token))
      .expect(200);
    expect((res.body as { items: TicketMessage[] }).items[0]?.attachmentUrls).toEqual([
      `memory://private/${up.fileKey}`,
    ]);
  });
});

describe('the conversation', () => {
  it('hides notes and staff ids, records the first answer and notifies the requester', async () => {
    const c = await fx.customer();
    const stranger = await fx.customer();
    const t = await opened(c.token);
    const path = `/tickets/${t.id}`;
    await asAdmin('post', `${path}/messages`)
      .send({ body: 'Looks like fraud?', internal: true })
      .expect(201);
    let row = must(await db().ticket.findUnique({ where: { id: t.id } }));
    expect(row).toMatchObject({ status: 'open', firstRespondedAt: null, assigneeId: null });

    const answer = await asAdmin('post', `${path}/messages`)
      .send({ body: 'Hello, checking now.' })
      .expect(201);
    row = must(await db().ticket.findUnique({ where: { id: t.id } }));
    expect(row).toMatchObject({ status: 'in_progress', assigneeId: adminId });
    expect(row.firstRespondedAt).not.toBeNull();

    const seen = await api().get(`/v1/support${path}/messages`).set(bearer(c.token)).expect(200);
    const items = (seen.body as { items: TicketMessage[] }).items;
    expect(items.map((m) => m.body)).toEqual(['Hello, checking now.', 'Please help']);
    expect(items[0]).toMatchObject({ authorId: null, authorRole: 'admin' });
    const all = await asAdmin('get', `${path}/messages`).expect(200);
    expect((all.body as { items: unknown[] }).items).toHaveLength(3);

    const event = must(
      await db().outboxEvent.findFirst({
        where: {
          aggregateId: t.id,
          push: {
            path: ['dedupeKey'],
            equals: `ticket-message:${(answer.body as TicketMessage).id}`,
          },
        },
      }),
    );
    expect(event.push).toMatchObject({
      app: 'customer',
      userIds: [c.userId],
      category: 'support',
    });

    await api().get(`/v1/support${path}`).set(bearer(stranger.token)).expect(404);
    await api().get(`/v1/support${path}/messages`).set(bearer(stranger.token)).expect(404);
    await reply(stranger.token, t.id).expect(404);
  });

  it('stops the resolution clock while waiting on the requester', async () => {
    const c = await fx.customer();
    const t = await opened(c.token);
    await asAdmin('post', `/tickets/${t.id}/messages`)
      .send({ body: 'Send a photo please', awaitCustomer: true })
      .expect(201);
    const waiting = must(await db().ticket.findUnique({ where: { id: t.id } }));
    expect(waiting.status).toBe('awaiting_customer');

    const auth = {
      userId: c.userId,
      roles: ['customer' as const],
      app: 'customer' as const,
      sessionId: 'x',
      via: 'bearer' as const,
    };
    const later = new Date(must(waiting.waitingSince).getTime() + 90 * MIN);
    await replyAsRequester(ctx.app, auth, t.id, { body: 'Here', attachmentFileKeys: [] }, later);
    const row = must(await db().ticket.findUnique({ where: { id: t.id } }));
    expect(row).toMatchObject({ status: 'in_progress', waitingSince: null });
    expect(minutesBetween(must(t.resolutionDueAt), row.resolutionDueAt)).toBe(90);
  });

  it('reopens a resolved ticket for 7 days, never a closed one', async () => {
    const c = await fx.customer();
    const t = await opened(c.token);
    const set = (status: string) => asAdmin('patch', `/tickets/${t.id}`).send({ status });
    await set('resolved').expect(200);
    const event = await db().outboxEvent.findFirst({
      where: { aggregateId: t.id, push: { path: ['titleKey'], string_contains: 'ticketResolved' } },
    });
    expect(event).not.toBeNull();
    await reply(c.token, t.id).expect(201);
    expect(must(await db().ticket.findUnique({ where: { id: t.id } }))).toMatchObject({
      status: 'open',
      resolvedAt: null,
    });

    await set('resolved').expect(200);
    await db().ticket.update({
      where: { id: t.id },
      data: { resolvedAt: new Date(Date.now() - 8 * 24 * 60 * MIN) },
    });
    await reply(c.token, t.id).expect(409);
    await set('closed').expect(200);
    await reply(c.token, t.id).expect(409);
  });
});

describe('the support desk', () => {
  it('moves the targets with the priority and assigns admins only', async () => {
    const c = await fx.customer();
    const t = await opened(c.token);
    const patch = (body: object) => asAdmin('patch', `/tickets/${t.id}`).send(body);
    const res = (await patch({ priority: 'urgent', assigneeId: adminId }).expect(200))
      .body as AdminTicket;
    expect(minutesBetween(t.createdAt, res.firstResponseDueAt)).toBe(15);
    expect(minutesBetween(t.createdAt, res.resolutionDueAt)).toBe(240);
    expect(res.assigneeId).toBe(adminId);
    await patch({ assigneeId: c.userId }).expect(400);
    await patch({}).expect(400);
    expect(await db().auditLog.count({ where: { targetId: t.id, action: 'ticket.update' } })).toBe(
      1,
    );
    await api()
      .get('/v1/admin/tickets')
      .set('x-forwarded-for', '10.8.8.10')
      .set(bearer(c.token))
      .expect(403);
  });

  it('lists overdue tickets and flags missed targets', async () => {
    const c = await fx.customer();
    const late = await opened(c.token);
    const fine = await opened(c.token);
    const ago = (m: number) => new Date(Date.now() - m * MIN);
    await db().ticket.update({ where: { id: late.id }, data: { firstResponseDueAt: ago(1) } });
    const list = async (q: string) =>
      (
        (await asAdmin('get', `/tickets?requesterId=${c.userId}${q}`).expect(200)).body as {
          items: AdminTicket[];
        }
      ).items;
    expect((await list('')).map((x) => [x.id, x.slaBreached])).toEqual([
      [late.id, true],
      [fine.id, false],
    ]);
    expect((await list('&overdue=true')).map((x) => x.id)).toEqual([late.id]);
    expect(await list('&unassigned=true')).toHaveLength(2);

    // Finished tickets leave the overdue list but keep the missed target on record.
    await db().$transaction((tx) => updateTicket(tx, late.id, { status: 'resolved' }));
    expect(await list('&overdue=true')).toEqual([]);
    expect((await list('&status=resolved'))[0]?.slaBreached).toBe(true);
  });
});
