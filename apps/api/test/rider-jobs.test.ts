import type { CodRemittance, CodSummary, CustomerOrder, RiderJob } from '@ebalangay/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recomputeTrustScores } from '../src/modules/riders/trust.js';
import { dispatchKit, type KitRider, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.8.8.8';

let zoneId = '';
const { api, db, tick, order, riderAt, openOffer, accept } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);

let admin = '';
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(admin));

type Leg = RiderJob['legs'][number];
const legUrl = (job: RiderJob, leg: Leg, action: string) =>
  `/v1/rider/deliveries/${job.deliveryId}/legs/${leg.id}/${action}`;
const riderPost = (r: KitRider, url: string) => api().post(url).set(bearer(r.token));
const pickupOf = (job: RiderJob, orderId: string) =>
  must(job.legs.find((l) => l.orderId === orderId && l.kind === 'pickup'));
const dropoffOf = (job: RiderJob, orderId: string) =>
  must(job.legs.find((l) => l.orderId === orderId && l.kind === 'dropoff'));
const orderRow = async (id: string) => must(await db().order.findUnique({ where: { id } }));
const riderRow = async (id: string) => must(await db().rider.findUnique({ where: { id } }));

/** A ready COD order dispatched to a nearby rider who accepted it. */
async function acceptedJob(customerNorthM = 1000) {
  const s = await fx.store();
  const r = await riderAt(300);
  const orderId = await order(s, 'ready', customerNorthM);
  await tick();
  const offer = must(await openOffer(r.riderId), 'offer');
  const job = (await accept(r, offer.id).expect(200)).body as RiderJob;
  return { r, orderId, job };
}

async function pickedUp(customerNorthM = 1000, before?: (orderId: string) => Promise<unknown>) {
  const j = await acceptedJob(customerNorthM);
  await before?.(j.orderId);
  await riderPost(j.r, legUrl(j.job, pickupOf(j.job, j.orderId), 'arrive'))
    .send({})
    .expect(200);
  const job = (
    await riderPost(j.r, legUrl(j.job, pickupOf(j.job, j.orderId), 'pickup'))
      .send({})
      .expect(200)
  ).body as RiderJob;
  return { ...j, job };
}

let photo = Buffer.alloc(0);
const deliver = (
  r: KitRider,
  job: RiderJob,
  orderId: string,
  fields: Record<string, string>,
  withPhoto = true,
) => {
  const req = riderPost(r, legUrl(job, dropoffOf(job, orderId), 'deliver'));
  for (const [k, v] of Object.entries(fields)) void req.field(k, v);
  if (withPhoto) void req.attach('photo', photo, 'proof.jpg');
  return req;
};

const due = async (orderId: string) => String((await orderRow(orderId)).totalCentavos);
const customerToken = async (orderId: string) =>
  fx.tokenFor(must((await orderRow(orderId)).customerId), ['customer'], 'customer');

beforeAll(async () => {
  ctx = await buildTestApp();
  photo = await proofPhoto();
  const u = await fx.user(['admin']);
  admin = fx.tokenFor(u.id, ['admin'], 'admin-web');
});
afterAll(async () => {
  // The last per-test zone overlaps zones later test files create: switch it off.
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
beforeEach(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('rider job actions', () => {
  it('walks a COD job: arrive, pickup, arrive, deliver with photo and cash', async () => {
    const { r, orderId, job } = await acceptedJob();
    await api().post('/v1/rider/status').set(bearer(r.token)).send({ status: 'online' });
    const active = await api().get('/v1/rider/deliveries/active').set(bearer(r.token)).expect(200);
    expect(active.body.jobs.map((j: RiderJob) => j.deliveryId)).toEqual([job.deliveryId]);

    const pickup = pickupOf(job, orderId);
    const dropoff = dropoffOf(job, orderId);
    // Wrong kind of stop.
    await riderPost(r, legUrl(job, dropoff, 'pickup'))
      .send({})
      .expect(400);
    let j = (
      await riderPost(r, legUrl(job, pickup, 'arrive'))
        .send({})
        .expect(200)
    ).body as RiderJob;
    expect(j.status).toBe('at_merchant');
    // A retried tap is harmless.
    await riderPost(r, legUrl(job, pickup, 'arrive'))
      .send({})
      .expect(200);
    // Can't hand over before pickup.
    await deliver(r, job, orderId, { collectedCentavos: await due(orderId) }).expect(409);

    j = (
      await riderPost(r, legUrl(job, pickup, 'pickup'))
        .send({})
        .expect(200)
    ).body as RiderJob;
    expect(j.status).toBe('picked_up');
    expect((await orderRow(orderId)).status).toBe('on_the_way');
    expect(j.orders[0]?.otpRequired).toBe(false);

    j = (
      await riderPost(r, legUrl(job, dropoff, 'arrive'))
        .send({})
        .expect(200)
    ).body as RiderJob;
    expect((await orderRow(orderId)).status).toBe('rider_nearby');
    expect(dropoffOf(j, orderId).status).toBe('arrived');

    // Photo required; cash amount required for COD.
    const noPhoto = await deliver(
      r,
      job,
      orderId,
      { collectedCentavos: await due(orderId) },
      false,
    ).expect(400);
    expect(noPhoto.body.error.details).toMatchObject({ field: 'photo' });
    await deliver(r, job, orderId, {}).expect(400);

    j = (await deliver(r, job, orderId, { collectedCentavos: await due(orderId) }).expect(200))
      .body as RiderJob;
    expect(j.status).toBe('delivered');
    const o = await orderRow(orderId);
    expect(o).toMatchObject({ status: 'delivered', paymentStatus: 'paid' });

    const proofs = await db().deliveryProof.findMany({ where: { legId: dropoff.id } });
    expect(proofs).toHaveLength(1);
    expect(proofs[0]?.type).toBe('photo');
    expect(await ctx.app.storage.head('private', must(proofs[0]?.fileKey))).not.toBeNull();
    const cod = must(await db().codCollection.findUnique({ where: { orderId } }));
    expect(cod).toMatchObject({ amountCentavos: o.totalCentavos, dueCentavos: o.totalCentavos });
    const rider = await riderRow(r.riderId);
    expect(rider).toMatchObject({ status: 'online', codBalanceCentavos: o.totalCentavos });
    const shift = must(
      await db().riderShift.findFirst({ where: { riderId: r.riderId, endedAt: null } }),
    );
    expect(shift).toMatchObject({ deliveryCount: 1, earningsCentavos: o.riderEarningCentavos });

    // Retried upload after success: same job back, nothing recorded twice.
    await deliver(r, job, orderId, { collectedCentavos: await due(orderId) }).expect(200);
    expect(await db().deliveryProof.count({ where: { legId: dropoff.id } })).toBe(1);
    // Someone else's job is invisible.
    const other = await fx.rider();
    await api().get(`/v1/rider/deliveries/${job.deliveryId}`).set(bearer(other.token)).expect(404);
  });

  it('records a COD shortfall with a note and alerts ops', async () => {
    const { r, orderId, job } = await pickedUp();
    const short = String(Number(await due(orderId)) - 5_000);
    const noNote = await deliver(r, job, orderId, { collectedCentavos: short }).expect(400);
    expect(noNote.body.error.details).toMatchObject({ field: 'note' });
    await deliver(r, job, orderId, { collectedCentavos: short, note: 'Customer short ₱50' }).expect(
      200,
    );
    const cod = must(await db().codCollection.findUnique({ where: { orderId } }));
    expect(cod.amountCentavos).toBe(BigInt(short));
    expect(cod.dueCentavos - cod.amountCentavos).toBe(5_000n);
    expect((await riderRow(r.riderId)).codBalanceCentavos).toBe(BigInt(short));
    const alert = await db().outboxEvent.findFirst({
      where: { aggregateId: orderId, event: 'admin.order_alert' },
    });
    expect((alert?.payload as { data: { kind: string } }).data.kind).toBe('cod_mismatch');
  });

  it('records contactless drops with their own proof type', async () => {
    const { r, orderId, job } = await pickedUp(1000, (id) =>
      db().order.update({ where: { id }, data: { contactless: true } }),
    );
    await deliver(r, job, orderId, { collectedCentavos: await due(orderId) }).expect(200);
    const proof = await db().deliveryProof.findFirst({
      where: { legId: dropoffOf(job, orderId).id },
    });
    expect(proof?.type).toBe('contactless_photo');
  });

  it('fails a delivery after pickup only, with reason and optional photo', async () => {
    const { r, orderId, job } = await acceptedJob();
    const dropoff = dropoffOf(job, orderId);
    const fail = () =>
      riderPost(r, legUrl(job, dropoff, 'fail')).field('reason', 'customer_unreachable');
    await fail().expect(409);

    await riderPost(r, legUrl(job, pickupOf(job, orderId), 'pickup'))
      .send({})
      .expect(200);
    await riderPost(r, legUrl(job, dropoff, 'fail'))
      .field('reason', 'bogus')
      .expect(400);
    const j = (
      await fail()
        .field('note', 'No answer after 3 calls')
        .attach('photo', await proofPhoto(), 'door.jpg')
        .expect(200)
    ).body as RiderJob;
    expect(j.status).toBe('failed');
    const o = await orderRow(orderId);
    expect(o).toMatchObject({
      status: 'failed',
      cancelReason: 'customer_unreachable: No answer after 3 calls',
    });
    const proof = await db().deliveryProof.findFirst({ where: { legId: dropoff.id } });
    expect(proof?.type).toBe('failed_attempt_photo');
    expect((await riderRow(r.riderId)).status).toBe('online');
    expect(await db().codCollection.count({ where: { orderId } })).toBe(0);
  });
});

describe('delivery code (OTP)', () => {
  it('issues a code at pickup for high-value orders; locks after too many wrong tries', async () => {
    const { r, orderId, job } = await pickedUp(1000, (id) =>
      db().order.update({ where: { id }, data: { totalCentavos: 250_000n } }),
    );
    expect((await orderRow(orderId)).deliveryOtpRequired).toBe(true);
    expect(job.orders[0]?.otpRequired).toBe(true);

    // The customer gets it by push + SMS and sees it on their order; the rider never does.
    const push = must(
      await db().outboxEvent.findFirst({
        where: {
          aggregateId: orderId,
          push: { path: ['titleKey'], equals: 'notifications:deliveryCode.title' },
        },
      }),
    );
    expect(push.rooms).toEqual([]);
    const code = (push.push as { params: { otp: string } }).params.otp;
    expect(code).toMatch(/^\d{4}$/);
    const mine = (
      await api()
        .get(`/v1/orders/${orderId}`)
        .set(bearer(await customerToken(orderId)))
        .expect(200)
    ).body as CustomerOrder;
    expect(mine.deliveryCode).toBe(code);
    const riderView = await api().get(`/v1/rider/orders/${orderId}`).set(bearer(r.token));
    expect(riderView.body).not.toHaveProperty('deliveryCode');

    const cash = { collectedCentavos: await due(orderId) };
    await deliver(r, job, orderId, cash).expect(400); // code missing
    const wrong = code === '0000' ? '1111' : '0000';
    for (let left = 4; left >= 1; left--) {
      const res = await deliver(r, job, orderId, { ...cash, otp: wrong }).expect(400);
      expect(res.body.error).toMatchObject({ code: 'OTP_INVALID', details: { remaining: left } });
    }
    const locked = await deliver(r, job, orderId, { ...cash, otp: wrong }).expect(400);
    expect(locked.body.error.details).toMatchObject({ remaining: 0, locked: true });
    // Locked: even the right code is refused now.
    await deliver(r, job, orderId, { ...cash, otp: code }).expect(400);
    const alert = await db().outboxEvent.findFirst({
      where: { aggregateId: orderId, event: 'admin.order_alert' },
    });
    expect((alert?.payload as { data: { kind: string } }).data.kind).toBe('otp_locked');
    expect((await orderRow(orderId)).status).toBe('on_the_way');
  });

  it('accepts the right code and records it as proof', async () => {
    const { r, orderId, job } = await pickedUp(1000, (id) =>
      db().order.update({ where: { id }, data: { deliveryOtpRequired: true } }),
    );
    const push = must(
      await db().outboxEvent.findFirst({
        where: {
          aggregateId: orderId,
          push: { path: ['titleKey'], equals: 'notifications:deliveryCode.title' },
        },
      }),
    );
    const code = (push.push as { params: { otp: string } }).params.otp;
    await deliver(r, job, orderId, { collectedCentavos: await due(orderId), otp: code }).expect(
      200,
    );
    const types = (
      await db().deliveryProof.findMany({ where: { legId: dropoffOf(job, orderId).id } })
    ).map((p) => p.type);
    expect(types.sort()).toEqual(['photo', 'pin']);
    const after = (
      await api()
        .get(`/v1/orders/${orderId}`)
        .set(bearer(await customerToken(orderId)))
        .expect(200)
    ).body as CustomerOrder;
    expect(after.deliveryCode).toBeNull();
  });

  it('requires a code for customers with repeated failed deliveries', async () => {
    const { orderId } = await pickedUp(1000, async (id) => {
      const customerId = must((await orderRow(id)).customerId);
      const s = await fx.store();
      for (let i = 0; i < 2; i++) {
        const other = await order(s, 'confirmed');
        await db().order.update({ where: { id: other }, data: { customerId, status: 'failed' } });
      }
    });
    expect((await orderRow(orderId)).deliveryOtpRequired).toBe(true);
  });
});

describe('COD remittance', () => {
  it('lets a rider remit cash and ops confirm or reject it', async () => {
    const a = await pickedUp();
    await deliver(a.r, a.job, a.orderId, { collectedCentavos: await due(a.orderId) }).expect(200);
    const r = a.r;
    const amount = Number(await due(a.orderId));

    const summary = (await api().get('/v1/rider/cod').set(bearer(r.token)).expect(200))
      .body as CodSummary;
    expect(summary).toMatchObject({ balanceCentavos: amount, pendingRemittanceCentavos: 0 });
    expect(summary.items.map((i) => i.orderId)).toEqual([a.orderId]);

    const remit = (body: object) =>
      api().post('/v1/rider/cod/remittances').set(bearer(r.token)).send(body);
    await remit({ amountCentavos: amount + 1, method: 'gcash', providerRef: 'X1' }).expect(400);
    await remit({ amountCentavos: amount, method: 'gcash' }).expect(400); // ref required
    const rejected = (
      await remit({ amountCentavos: amount, method: 'gcash', providerRef: 'G1' }).expect(201)
    ).body as CodRemittance;
    // The pending one already covers the whole balance.
    await remit({ amountCentavos: 1, method: 'cash_hub' }).expect(400);

    await asAdmin('post', `/cod/remittances/${rejected.id}/reject`).send({}).expect(400);
    const rej = (
      await asAdmin('post', `/cod/remittances/${rejected.id}/reject`)
        .send({ note: 'Reference not found' })
        .expect(200)
    ).body as CodRemittance;
    expect(rej.status).toBe('rejected');
    expect((await riderRow(r.riderId)).codBalanceCentavos).toBe(BigInt(amount));

    const good = (await remit({ amountCentavos: amount, method: 'cash_hub' }).expect(201))
      .body as CodRemittance;
    const list = await asAdmin(
      'get',
      `/cod/remittances?status=pending&riderId=${r.riderId}`,
    ).expect(200);
    expect(list.body.items.map((x: CodRemittance) => x.id)).toEqual([good.id]);

    const ok = (await asAdmin('post', `/cod/remittances/${good.id}/confirm`).send({}).expect(200))
      .body as CodRemittance;
    expect(ok).toMatchObject({ status: 'confirmed' });
    expect(ok.confirmedAt).not.toBeNull();
    await asAdmin('post', `/cod/remittances/${good.id}/confirm`).send({}).expect(409);
    expect((await riderRow(r.riderId)).codBalanceCentavos).toBe(0n);
    const col = must(await db().codCollection.findUnique({ where: { orderId: a.orderId } }));
    expect(col.remittanceId).toBe(good.id);
    const after = (await api().get('/v1/rider/cod').set(bearer(r.token)).expect(200))
      .body as CodSummary;
    expect(after).toMatchObject({ balanceCentavos: 0, items: [] });

    const audits = await db().auditLog.findMany({
      where: { targetId: { in: [good.id, rejected.id] } },
    });
    expect(audits.map((x) => x.action).sort()).toEqual([
      'rider.cod_remittance.confirm',
      'rider.cod_remittance.reject',
    ]);
    // Riders can't review remittances.
    await api()
      .post(`/v1/admin/cod/remittances/${good.id}/confirm`)
      .set('x-forwarded-for', ADMIN_IP)
      .set(bearer(r.token))
      .send({})
      .expect(403);
  });
});

describe('trust score job', () => {
  it('scores riders with enough offers and keeps admin overrides', async () => {
    const { job } = await acceptedJob();
    const busy = await fx.rider();
    const quiet = await fx.rider();
    const expiresAt = new Date();
    await db().deliveryOffer.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        deliveryId: job.deliveryId,
        riderId: busy.riderId,
        status: i < 5 ? 'accepted' : 'declined',
        expiresAt,
      })),
    });
    await db().deliveryOffer.create({
      data: { deliveryId: job.deliveryId, riderId: quiet.riderId, status: 'declined', expiresAt },
    });
    await db().rider.update({ where: { id: busy.riderId }, data: { trustScoreOverride: 90 } });

    await recomputeTrustScores({ db: db() });
    // 0.4 * 0.5 + 0.3 * 1 (no finished jobs) + 0.3 * 0.5 (no ratings) = 65
    expect(await riderRow(busy.riderId)).toMatchObject({ trustScore: 65, trustScoreOverride: 90 });
    const q = await riderRow(quiet.riderId);
    expect(q.trustScore).toBe(50);
    expect(q.trustScoreUpdatedAt).not.toBeNull();
  });
});
