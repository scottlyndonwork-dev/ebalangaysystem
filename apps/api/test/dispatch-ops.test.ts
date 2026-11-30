import {
  type DispatchAttemptView,
  type DispatchQueueItem,
  type JobOffer,
  type RiderJob,
  type RiderStatusResult,
  Rooms,
  SocketEvent,
} from '@ebalangay/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dispatchKit, type KitRider } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.8.8.8';

let zoneId = '';
const { api, db, tick, move, order, riderAt, openOffer, deliveryOf, attempts, accept } =
  dispatchKit(
    () => ctx,
    fx,
    () => zoneId,
  );

let admin = '';
const asAdmin = (method: 'get' | 'post' | 'patch', path: string, token = admin) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(token));
const assign = (deliveryId: string, riderId: string, reason = 'ops call') =>
  asAdmin('post', `/deliveries/${deliveryId}/assign`).send({ riderId, reason });
const setStatus = (r: KitRider, status: 'online' | 'offline') =>
  api().post('/v1/rider/status').set(bearer(r.token)).send({ status });
const orderRow = async (id: string) => must(await db().order.findUnique({ where: { id } }));
const riderRow = async (id: string) => must(await db().rider.findUnique({ where: { id } }));

beforeAll(async () => {
  ctx = await buildTestApp();
  const u = await fx.user(['admin']);
  admin = fx.tokenFor(u.id, ['admin'], 'admin-web');
});
afterAll(async () => {
  // The last per-test zone overlaps zones later test files create: switch it off.
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
// A zone per test (see dispatch.test.ts): searches from earlier tests can't leak in.
beforeEach(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('batching', () => {
  it('pairs two nearby orders into one delivery and re-offers it to the same rider', async () => {
    const s = await fx.store();
    const r = await riderAt(300);
    const a = await order(s, 'ready', 1000);
    const b = await order(s, 'ready', 1200);

    expect(await tick()).toMatchObject({ started: 2, batched: 1 });
    const d = await deliveryOf(a);
    expect((await deliveryOf(b)).id).toBe(d.id);
    // Both pickups (same store) first, then the nearer drop-off.
    expect(d.legs.map((l) => [l.sequence, l.kind, l.orderId])).toEqual([
      [1, 'pickup', expect.any(String)],
      [2, 'pickup', expect.any(String)],
      [3, 'dropoff', a],
      [4, 'dropoff', b],
    ]);
    const [oa, ob] = [await orderRow(a), await orderRow(b)];
    expect(d.riderFeeCentavos).toBe(oa.riderEarningCentavos + ob.riderEarningCentavos);

    // Same tick, same timestamp: look rows up by outcome.
    const log = await attempts(d.id);
    const by = (o: string) =>
      must(
        log.find((x) => x.outcome === o),
        o,
      );
    expect(log.map((x) => x.outcome).sort()).toEqual(['batched', 'offered', 'superseded']);
    expect(by('batched')).toMatchObject({ orderId: b });
    const first = by('superseded');
    expect(first).toMatchObject({ reason: 'batched', riderId: r.riderId });
    // The first rider saw a one-order job: told it is gone, then offered the batch first.
    expect(by('offered').riderId).toBe(r.riderId);
    expect(
      await db().outboxEvent.findFirst({
        where: { event: SocketEvent.RIDER_JOB_CANCELLED, aggregateId: must(first.offerId) },
      }),
    ).toMatchObject({ rooms: [Rooms.rider(r.riderId)] });

    const cur = await api().get('/v1/rider/offers/current').set(bearer(r.token)).expect(200);
    const job = must((cur.body as { offer: JobOffer | null }).offer);
    expect(job.orders?.map((o) => o.orderId).sort()).toEqual([a, b].sort());
    expect(job.riderFeeCentavos).toBe(Number(d.riderFeeCentavos));

    const res = await accept(r, job.offerId).expect(200);
    expect((res.body as RiderJob).orders).toHaveLength(2);
    for (const id of [a, b]) {
      expect(await orderRow(id)).toMatchObject({ status: 'rider_assigned', riderId: r.riderId });
    }
  });

  it('keeps orders apart when the combined route adds too much time', async () => {
    const s = await fx.store();
    const a = await order(s, 'ready', 1000);
    const b = await order(s, 'ready', -4000);
    expect(await tick()).toMatchObject({ started: 2, batched: 0 });
    const [da, dbb] = [await deliveryOf(a), await deliveryOf(b)];
    expect(da.id).not.toBe(dbb.id);
    expect(dbb.legs).toHaveLength(2);
  });

  it('never joins an escalated search or more than the max orders', async () => {
    const s = await fx.store();
    const a = await order(s);
    await tick();
    const d = await deliveryOf(a);
    await db().delivery.update({ where: { id: d.id }, data: { escalatedAt: new Date() } });
    const b = await order(s);
    await tick();
    expect((await deliveryOf(b)).id).not.toBe(d.id);

    // b's delivery takes c (2 orders, the default max); d is the third and opens its own.
    const c = await order(s);
    await tick();
    expect((await deliveryOf(c)).id).toBe((await deliveryOf(b)).id);
    const e = await order(s);
    await tick();
    expect((await deliveryOf(e)).legs).toHaveLength(2);
  });
});

describe('admin dispatch', () => {
  it('is admin-only', async () => {
    const r = await fx.rider();
    await asAdmin('get', `/dispatch/queue?zoneId=${zoneId}`, r.token).expect(403);
  });

  it('assigns a searching batch: every order moves, offers withdrawn, audited', async () => {
    const s = await fx.store();
    const a = await order(s);
    const b = await order(s);
    await tick();
    const d = await deliveryOf(a);
    expect((await deliveryOf(b)).id).toBe(d.id);

    const off = await fx.rider();
    await setStatus(off, 'offline').expect(200);
    const err = await assign(d.id, off.riderId).expect(400);
    expect(err.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    const r = await fx.rider();
    await assign(randomId(), r.riderId).expect(404);

    const res = await assign(d.id, r.riderId).expect(200);
    const job = res.body as RiderJob;
    expect(job).toMatchObject({ deliveryId: d.id, status: 'assigned' });
    expect(job.orders.map((o) => o.status)).toEqual(['rider_assigned', 'rider_assigned']);
    expect(await riderRow(r.riderId)).toMatchObject({ status: 'on_delivery' });
    expect((await attempts(d.id)).at(-1)).toMatchObject({
      outcome: 'manual_assign',
      riderId: r.riderId,
      reason: 'ops call',
    });
    const audit = must(
      await db().auditLog.findFirst({ where: { action: 'dispatch.assign', targetId: d.id } }),
    );
    expect(audit.metadata).toMatchObject({ riderId: r.riderId, reason: 'ops call' });
  });

  it('reassigns before pickup and refuses after', async () => {
    const s = await fx.store();
    const a = await order(s);
    const r1 = await riderAt(300);
    await tick();
    await accept(r1, must(await openOffer(r1.riderId)).id).expect(200);
    const d = await deliveryOf(a);
    const before = await orderRow(a);
    const r2 = await fx.rider();

    await assign(d.id, r1.riderId).expect(409);
    await assign(d.id, r2.riderId, 'bike broke down').expect(200);
    const after = await orderRow(a);
    expect(after).toMatchObject({ status: 'rider_assigned', riderId: r2.riderId });
    expect(after.version).toBe(before.version + 1);
    expect((await deliveryOf(a)).riderId).toBe(r2.riderId);
    expect(await riderRow(r1.riderId)).toMatchObject({ status: 'online' });
    expect(await riderRow(r2.riderId)).toMatchObject({ status: 'on_delivery' });
    expect(
      await db().outboxEvent.findFirst({
        where: { event: SocketEvent.RIDER_JOB_CANCELLED, aggregateId: d.id },
        orderBy: { id: 'desc' },
      }),
    ).toMatchObject({ rooms: [Rooms.rider(r1.riderId)] });
    const upd = must(
      await db().outboxEvent.findFirst({
        where: { event: SocketEvent.ORDER_UPDATED, aggregateId: a, version: after.version },
      }),
    );
    expect(upd.rooms).toContain(Rooms.rider(r2.riderId));
    expect((await attempts(d.id)).at(-1)).toMatchObject({
      outcome: 'reassigned',
      riderId: r2.riderId,
      metadata: expect.objectContaining({ fromRiderId: r1.riderId }),
    });
    expect(
      await db().auditLog.count({ where: { action: 'dispatch.reassign', targetId: d.id } }),
    ).toBe(1);

    // The delivery code can be required until pickup, not after.
    await asAdmin('post', `/orders/${a}/require-otp`).send({ reason: 'flagged' }).expect(204);
    expect(await orderRow(a)).toMatchObject({ deliveryOtpRequired: true });
    expect(await db().auditLog.count({ where: { action: 'order.require_otp', targetId: a } })).toBe(
      1,
    );

    await move(a, 'rider_at_merchant', 'rider');
    await move(a, 'picked_up', 'rider');
    const r3 = await fx.rider();
    await assign(d.id, r3.riderId).expect(409);
    await asAdmin('post', `/orders/${a}/require-otp`).send({ reason: 'late' }).expect(409);
    await asAdmin('post', `/orders/${randomId()}/require-otp`).send({ reason: 'x' }).expect(404);
  });

  it('accept racing an admin assign leaves one consistent holder', async () => {
    const s = await fx.store();
    const a = await order(s);
    const r1 = await riderAt(300);
    await tick();
    const offer = must(await openOffer(r1.riderId));
    const r2 = await fx.rider();

    const [acc, adm] = await Promise.all([
      accept(r1, offer.id),
      assign(offer.deliveryId, r2.riderId),
    ]);
    // Assign first: the offer is withdrawn (409). Accept first: the assign becomes a reassign.
    expect(adm.status).toBe(200);
    expect([200, 409]).toContain(acc.status);
    const d = await deliveryOf(a);
    const o = await orderRow(a);
    expect(d.riderId).toBe(r2.riderId);
    expect(o).toMatchObject({ status: 'rider_assigned', riderId: r2.riderId });
    expect(await riderRow(r2.riderId)).toMatchObject({ status: 'on_delivery' });
    expect(await riderRow(r1.riderId)).toMatchObject({ status: 'online' });
  });

  it('lists the queue oldest first, filters escalated, pages, and shows attempts', async () => {
    const [s1, s2] = [await fx.store(), await fx.store()];
    const a = await order(s1, 'ready', 1000);
    // Far enough apart that they don't batch.
    const b = await order(s2, 'ready', -4000);
    await tick();
    const [da, dbb] = [await deliveryOf(a), await deliveryOf(b)];
    expect(da.id).not.toBe(dbb.id);
    await db().delivery.update({ where: { id: dbb.id }, data: { escalatedAt: new Date() } });

    const all = await asAdmin('get', `/dispatch/queue?zoneId=${zoneId}`).expect(200);
    const items = (all.body as { items: DispatchQueueItem[] }).items;
    expect(items.map((i) => i.deliveryId)).toEqual([da.id, dbb.id].sort());
    expect(items.find((i) => i.deliveryId === da.id)).toMatchObject({
      status: 'searching',
      searchRadiusM: 3000,
      escalatedAt: null,
      offersMade: 0,
      orders: [{ orderId: a, status: 'ready' }],
    });

    const esc = await asAdmin('get', `/dispatch/queue?zoneId=${zoneId}&state=escalated`);
    expect((esc.body as { items: DispatchQueueItem[] }).items.map((i) => i.deliveryId)).toEqual([
      dbb.id,
    ]);
    const srch = await asAdmin('get', `/dispatch/queue?zoneId=${zoneId}&state=searching`);
    expect((srch.body as { items: DispatchQueueItem[] }).items.map((i) => i.deliveryId)).toEqual([
      da.id,
    ]);

    const p1 = await asAdmin('get', `/dispatch/queue?zoneId=${zoneId}&limit=1`).expect(200);
    const page1 = p1.body as { items: DispatchQueueItem[]; nextCursor: string | null };
    expect(page1.items).toHaveLength(1);
    const p2 = await asAdmin(
      'get',
      `/dispatch/queue?zoneId=${zoneId}&limit=1&cursor=${must(page1.nextCursor)}`,
    ).expect(200);
    const page2 = p2.body as { items: DispatchQueueItem[]; nextCursor: string | null };
    expect(page2.items.map((i) => i.deliveryId)).not.toContain(page1.items[0]?.deliveryId);
    expect(page2.nextCursor).toBeNull();

    const log = await asAdmin('get', `/deliveries/${da.id}/attempts`).expect(200);
    expect((log.body as { items: DispatchAttemptView[] }).items.map((x) => x.outcome)).toEqual([
      'no_candidates',
    ]);
    await asAdmin('get', `/deliveries/${randomId()}/attempts`).expect(404);
  });

  it('overrides and clears the rider Trust Score', async () => {
    const r = await fx.rider();
    const set = await asAdmin('patch', `/riders/${r.riderId}/trust-score`)
      .send({ score: 85, note: 'top performer' })
      .expect(200);
    expect(set.body).toEqual({
      riderId: r.riderId,
      trustScore: 50,
      trustScoreOverride: 85,
      effectiveTrustScore: 85,
    });
    const clear = await asAdmin('patch', `/riders/${r.riderId}/trust-score`)
      .send({ score: null, note: 'back to computed' })
      .expect(200);
    expect(clear.body).toMatchObject({ trustScoreOverride: null, effectiveTrustScore: 50 });
    const audits = await db().auditLog.findMany({
      where: { action: 'rider.trust_score.override', targetId: r.riderId },
      orderBy: { id: 'asc' },
    });
    expect(audits.map((x) => x.metadata)).toEqual([
      { from: null, to: 85, note: 'top performer' },
      { from: 85, to: null, note: 'back to computed' },
    ]);
    await asAdmin('patch', `/riders/${r.riderId}/trust-score`)
      .send({ score: 101, note: 'x' })
      .expect(400);
  });
});

describe('rider online/offline', () => {
  it('opens a shift on going online and ends it on going offline', async () => {
    const r = await fx.rider();
    const off = await setStatus(r, 'offline').expect(200);
    expect(off.body).toEqual({ status: 'offline', shiftId: null, shiftStartedAt: null });

    const on = (await setStatus(r, 'online').expect(200)).body as RiderStatusResult;
    expect(on.status).toBe('online');
    const shift = must(await db().riderShift.findUnique({ where: { id: must(on.shiftId) } }));
    expect(shift).toMatchObject({ riderId: r.riderId, zoneId, endedAt: null });
    // Idempotent: same shift.
    expect(((await setStatus(r, 'online')).body as RiderStatusResult).shiftId).toBe(shift.id);

    await setStatus(r, 'offline').expect(200);
    const ended = must(await db().riderShift.findUnique({ where: { id: shift.id } }));
    expect(ended.endedAt).not.toBeNull();
    expect(await riderRow(r.riderId)).toMatchObject({ status: 'offline' });
  });

  it('passes an open offer on, and refuses offline while on a delivery', async () => {
    const s = await fx.store();
    await order(s);
    const r1 = await riderAt(250);
    const r2 = await riderAt(400);
    await tick();
    const o1 = must(await openOffer(r1.riderId));

    await setStatus(r1, 'offline').expect(200);
    expect(await db().deliveryOffer.findUnique({ where: { id: o1.id } })).toMatchObject({
      status: 'declined',
    });
    expect((await attempts(o1.deliveryId)).find((x) => x.offerId === o1.id)).toMatchObject({
      outcome: 'declined',
      reason: 'went_offline',
    });
    const o2 = must(await openOffer(r2.riderId));
    expect(o2.deliveryId).toBe(o1.deliveryId);

    await accept(r2, o2.id).expect(200);
    const res = await setStatus(r2, 'offline').expect(409);
    expect(res.body).toMatchObject({ error: { code: 'RIDER_ON_DELIVERY' } });
    expect(await riderRow(r2.riderId)).toMatchObject({ status: 'on_delivery' });
  });

  it('is for approved riders only', async () => {
    const r = await fx.rider();
    await db().rider.update({
      where: { id: r.riderId },
      data: { verificationStatus: 'pending', status: 'offline' },
    });
    await setStatus(r, 'online').expect(403);
    await api()
      .post('/v1/rider/status')
      .set(bearer(r.token))
      .send({ status: 'on_delivery' })
      .expect(400);
  });
});

function randomId() {
  return '0190a0b0-0000-7000-8000-000000000000';
}
