import { type RiderIncidentView, SocketEvent } from '@ebalangay/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { monitorSafety } from '../src/modules/riders/safety.js';
import { WellnessKeys } from '../src/modules/riders/wellness.js';
import { dispatchKit, type KitRider } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);

let zoneId = '';
const { api, db, north, pickedUp, acceptedJob } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);
const redis = () => ctx.app.redis;
const MIN = 60_000;
const later = (t0: Date, minutes: number) => new Date(t0.getTime() + minutes * MIN);

const events = (aggregateId: string, event: string) =>
  db().outboxEvent.findMany({ where: { aggregateId, event }, orderBy: { createdAt: 'asc' } });
/** no_response alerts only (GPS goes stale at the virtual times too, raising no_gps). */
const noResponse = async (deliveryId: string) =>
  (await events(deliveryId, SocketEvent.ADMIN_RIDER_ALERT)).filter(
    (e) => (e.payload as { data: { kind: string } }).data.kind === 'no_response',
  );
const monitor = (at: Date) => monitorSafety({ db: db(), redis: redis() }, at);

/** Pings `m` metres north of the fixture centre, dated `offsetMs` after now. */
let pingOffset = 0;
const ping = (r: KitRider, m: number) =>
  api()
    .post('/v1/rider/location')
    .set(bearer(r.token))
    .send({
      pings: [
        {
          ...north(m),
          heading: 0,
          speedMps: 0,
          accuracyM: 5,
          // Strictly increasing: ingest drops pings not newer than the last one stored.
          recordedAt: new Date(Date.now() + ++pingOffset * 100).toISOString(),
        },
      ],
    })
    .expect(200);

/** A picked-up job already past its ETA, with the rider parked at 500 m. */
async function lateJob() {
  const j = await pickedUp();
  await db().order.update({
    where: { id: j.orderId },
    data: { etaAt: new Date(Date.now() - MIN) },
  });
  await ping(j.r, 500);
  return j;
}

beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
beforeEach(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('wellness check', () => {
  it('asks "Are you okay?" after 10 still minutes past ETA, then alerts ops once', async () => {
    const t0 = new Date();
    const { r, orderId, job } = await lateJob();

    await monitor(later(t0, 5));
    expect(await events(job.deliveryId, SocketEvent.RIDER_SAFETY)).toHaveLength(0);

    await monitor(later(t0, 11));
    await monitor(later(t0, 12));
    const asks = await events(job.deliveryId, SocketEvent.RIDER_SAFETY);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.rooms).toEqual([`rider:${r.riderId}`]);
    expect(asks[0]?.payload).toMatchObject({
      data: { riderId: r.riderId, deliveryId: job.deliveryId, kind: 'are_you_ok' },
    });
    expect(asks[0]?.push).toMatchObject({
      userIds: [r.userId],
      titleKey: 'notifications:areYouOk.title',
      app: 'rider',
    });
    expect(await noResponse(job.deliveryId)).toHaveLength(0);

    // 5 min after the ask without an answer.
    await monitor(later(t0, 17));
    await monitor(later(t0, 18));
    const alerts = await noResponse(job.deliveryId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.rooms).toEqual(['admin']);
    expect(alerts[0]?.payload).toMatchObject({
      data: { riderId: r.riderId, orderIds: [orderId], kind: 'no_response' },
    });
  });

  it('leaves riders alone before the ETA or while moving', async () => {
    const t0 = new Date();
    const early = await pickedUp();
    await db().order.update({
      where: { id: early.orderId },
      data: { etaAt: later(t0, 60) },
    });
    await ping(early.r, 500);
    // Not picked up yet: no check even when late and still.
    const waiting = await acceptedJob();
    await db().order.update({
      where: { id: waiting.orderId },
      data: { etaAt: new Date(t0.getTime() - MIN) },
    });
    await ping(waiting.r, 500);

    await monitor(later(t0, 20));
    expect(await events(early.job.deliveryId, SocketEvent.RIDER_SAFETY)).toHaveLength(0);
    expect(await events(waiting.job.deliveryId, SocketEvent.RIDER_SAFETY)).toHaveLength(0);
  });

  it('an answer clears the check, records it and stops the alert', async () => {
    const t0 = new Date();
    const { r, job } = await lateJob();
    await monitor(later(t0, 11));
    expect(await redis().get(WellnessKeys.ask(job.deliveryId))).not.toBeNull();

    // Someone else's delivery is not found.
    const other = await fx.rider();
    await api()
      .post('/v1/rider/safety/ok')
      .set(bearer(other.token))
      .send({ deliveryId: job.deliveryId })
      .expect(404);

    await api()
      .post('/v1/rider/safety/ok')
      .set(bearer(r.token))
      .send({ deliveryId: job.deliveryId })
      .expect(204);
    expect(await redis().get(WellnessKeys.ask(job.deliveryId))).toBeNull();
    const checks = await db().safetyCheck.findMany({
      where: { riderId: r.riderId, type: 'wellness' },
    });
    expect(checks).toHaveLength(1);
    expect(checks[0]?.passed).toBe(true);

    // Answering again with nothing open is harmless and records nothing.
    await api().post('/v1/rider/safety/ok').set(bearer(r.token)).send({}).expect(204);
    expect(await db().safetyCheck.count({ where: { riderId: r.riderId, type: 'wellness' } })).toBe(
      1,
    );

    // Past the answer timeout: no alert (the answer also restarted the still clock).
    await monitor(later(t0, 17));
    expect(await noResponse(job.deliveryId)).toHaveLength(0);
  });

  it('moving again counts as an answer and restarts the still clock', async () => {
    const t0 = new Date();
    const { r, job } = await lateJob();
    const before = must(await redis().hget(WellnessKeys.anchor(r.riderId), 'at'));
    await ping(r, 520); // within 50 m: the anchor stays
    expect(await redis().hget(WellnessKeys.anchor(r.riderId), 'at')).toBe(before);

    await monitor(later(t0, 11));
    expect(await redis().get(WellnessKeys.ask(job.deliveryId))).not.toBeNull();
    await ping(r, 800);
    expect(await redis().get(WellnessKeys.ask(job.deliveryId))).toBeNull();
    expect(Number(await redis().hget(WellnessKeys.anchor(r.riderId), 'at'))).toBeGreaterThan(
      Number(before),
    );
    await monitor(later(t0, 17));
    expect(await noResponse(job.deliveryId)).toHaveLength(0);
  });
});

describe('incident reports', () => {
  const report = (r: KitRider, body: Record<string, unknown>) =>
    api().post('/v1/rider/incidents').set(bearer(r.token)).send(body);

  it('records the incident, alerts ops and pushes the ETA back by severity', async () => {
    const { r, orderId } = await pickedUp();
    const eta = later(new Date(), 30);
    await db().order.update({ where: { id: orderId }, data: { etaAt: eta } });
    const v0 = must(await db().order.findUnique({ where: { id: orderId } })).version;

    const res = await report(r, {
      orderId,
      type: 'vehicle',
      severity: 'high',
      description: 'Flat tyre on J.C. Aquino Ave',
      location: north(600),
    }).expect(201);
    const incident = res.body as RiderIncidentView;
    expect(incident).toMatchObject({
      riderId: r.riderId,
      orderId,
      type: 'vehicle',
      severity: 'high',
      status: 'open',
    });
    expect(incident.location?.lat).toBeCloseTo(north(600).lat, 6);

    const alert = await events(incident.id, SocketEvent.ADMIN_INCIDENT);
    expect(alert).toHaveLength(1);
    expect(alert[0]?.rooms).toEqual(['admin']);
    expect(alert[0]?.payload).toMatchObject({
      data: { incidentId: incident.id, riderId: r.riderId, orderId, severity: 'high' },
    });

    const o = must(await db().order.findUnique({ where: { id: orderId } }));
    expect(o.etaAt?.getTime()).toBe(eta.getTime() + 20 * MIN);
    expect(o.version).toBe(v0 + 1);
    const updates = await events(orderId, SocketEvent.ORDER_UPDATED);
    const last = must(updates.at(-1));
    expect(last.version).toBe(o.version);
    expect(last.payload).toMatchObject({ data: { etaAt: o.etaAt?.toISOString() } });
    expect(last.push).toMatchObject({
      userIds: [o.customerId],
      titleKey: 'notifications:deliveryDelayed.title',
      app: 'customer',
    });
  });

  it('without an order, delays every live order the rider carries (from now when overdue)', async () => {
    const { r, orderId } = await pickedUp();
    await db().order.update({ where: { id: orderId }, data: { etaAt: later(new Date(), -10) } });
    const before = Date.now();
    await report(r, { type: 'other', severity: 'low', description: 'Road closed' }).expect(201);
    const eta = must(must(await db().order.findUnique({ where: { id: orderId } })).etaAt);
    expect(eta.getTime()).toBeGreaterThanOrEqual(before + 5 * MIN);
    expect(eta.getTime()).toBeLessThan(Date.now() + 5 * MIN + 1000);
  });

  it("validates the body and refuses other riders' orders", async () => {
    const { orderId } = await pickedUp();
    const other = await fx.rider();
    await report(other, { orderId, type: 'accident', description: 'x' }).expect(404);
    await report(other, { type: 'meteor', description: 'x' }).expect(400);
    await report(other, { type: 'sos', description: '' }).expect(400);
    const c = await fx.customer(100);
    await api()
      .post('/v1/rider/incidents')
      .set(bearer(c.token))
      .send({ type: 'sos', description: 'help' })
      .expect(403);
  });
});
