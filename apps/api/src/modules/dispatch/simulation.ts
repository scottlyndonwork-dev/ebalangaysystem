/**
 * Dispatch simulation (the 2D acceptance run). It builds a throwaway zone with stores,
 * customers and riders, then drives a virtual clock: orders arrive in waves, the merchant
 * confirms and prepares them, and every step pings rider positions, runs the dispatch tick and
 * lets the simulated riders answer offers and work their jobs. Everything goes through the real
 * service functions (placeOrder, dispatchTick, acceptOffer, arriveLeg, deliverLeg, ...).
 *
 * It writes real rows: run it against the test database only (the CLI enforces this).
 */
import { randomInt, randomUUID } from 'node:crypto';
import { createOrderInputSchema, type LatLng, type RiderJob } from '@ebalangay/shared';
import sharp from 'sharp';
import type { Db } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { haversineM } from '../../lib/geo.js';
import type { Storage } from '../../lib/storage.js';
import type { RedisClient } from '../../redis.js';
import { placeOrder } from '../orders/place.js';
import { transitionOrder } from '../orders/transitions.js';
import { ingestRiderLocation, LocationKeys } from '../tracking/location.js';
import { cooldownKey } from './candidates.js';
import { dispatchTick } from './engine.js';
import { activeJobs, arriveLeg, deliverLeg, deliveryCodeFor, pickupLeg } from './job-actions.js';
import { DELIVERY_ACTIVE } from './legs.js';
import { acceptOffer, declineOffer } from './offers.js';
import { loadDispatchSettings } from './settings.js';

export interface SimOptions {
  riders?: number;
  orders?: number;
  stores?: number;
  /** Same seed, same choices (DB timing aside). */
  seed?: number;
  stepSeconds?: number;
  /** Hard stop on the virtual clock. */
  maxMinutes?: number;
  start?: Date;
  /** Share of offers accepted / declined; the rest are ignored and expire. */
  acceptRate?: number;
  declineRate?: number;
}

export interface SimDeps {
  db: Db;
  redis: RedisClient;
  storage: Storage;
  encryptionKey: string;
  log?: { info(obj: object, msg: string): void };
}

export interface SimSummary {
  zoneId: string;
  riders: number;
  orders: number;
  virtualMinutes: number;
  delivered: number;
  /** Escalated to ops and still without a rider when the run ended. */
  escalatedOpen: number;
  /** Orders neither delivered nor escalated (should be empty). */
  unfinished: { orderId: string; status: string }[];
  deliveries: number;
  /** Deliveries carrying more than one order. */
  batchedDeliveries: number;
  escalations: number;
  offers: { total: number; accepted: number; declined: number; expired: number; other: number };
  riderChoices: { accept: number; decline: number; ignore: number };
  attempts: number;
  /** Offers without an attempt row, closed offers with an open attempt, deliveries with none. */
  attemptGaps: number;
  maxConcurrentSeen: number;
  maxConcurrentAllowed: number;
}

const DEFAULTS = {
  riders: 20,
  orders: 50,
  stores: 3,
  seed: 1,
  stepSeconds: 5,
  maxMinutes: 180,
  acceptRate: 0.7,
  declineRate: 0.2,
};
const RIDER_SPEED_MPS = 7; // ~25 km/h in town
const PING_EVERY_S = 15;
const ARRIVE_WITHIN_M = 40;
const WAVE_EVERY_S = 120;
const M_PER_DEG_LAT = 111_320;

/** mulberry32: small seeded PRNG so runs are repeatable. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const phone = () => `+639${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;

function offset(c: LatLng, northM: number, eastM: number): LatLng {
  return {
    lat: c.lat + northM / M_PER_DEG_LAT,
    lng: c.lng + eastM / (M_PER_DEG_LAT * Math.cos((c.lat * Math.PI) / 180)),
  };
}

function stepToward(from: LatLng, to: LatLng, metres: number): LatLng {
  const d = haversineM(from, to);
  if (d <= metres) return to;
  const f = metres / d;
  return { lat: from.lat + (to.lat - from.lat) * f, lng: from.lng + (to.lng - from.lng) * f };
}

interface SimRider {
  riderId: string;
  userId: string;
  pos: LatLng;
}

interface Decision {
  choice: 'accept' | 'decline' | 'ignore';
  at: number;
}

interface PlannedOrder {
  at: number;
  storeIdx: number;
  dropoff: LatLng;
}

// ---------- world ----------

async function buildWorld(db: Db, o: typeof DEFAULTS, rand: () => number) {
  // A random spot so repeated runs (and test-file zones) never overlap.
  const center = { lat: 6 + rand() * 10, lng: 119 + rand() * 6 };
  const d = 0.05;
  const zone = await db.zone.create({
    data: {
      name: `sim-${randomUUID()}`,
      city: 'Sim City',
      province: 'Sim',
      boundaryGeojson: {
        type: 'Polygon',
        coordinates: [
          [
            [center.lng - d, center.lat - d],
            [center.lng + d, center.lat - d],
            [center.lng + d, center.lat + d],
            [center.lng - d, center.lat + d],
            [center.lng - d, center.lat - d],
          ],
        ],
      },
      baseDeliveryFeeCentavos: 4900n,
      perKmFeeCentavos: 1000n,
    },
  });

  const stores = [];
  for (let i = 0; i < o.stores; i++) {
    const at = offset(center, (rand() - 0.5) * 1500, (rand() - 0.5) * 1500);
    const m = await db.merchant.create({
      data: {
        slug: `sim-${randomUUID().slice(0, 8)}`,
        name: `Sim Store ${i + 1}`,
        businessType: 'restaurant',
        status: 'active',
        phone: '+639171234567',
        addressLine: 'Sim St',
        barangay: 'Sim',
        city: 'Sim City',
        province: 'Sim',
        lat: at.lat,
        lng: at.lng,
        zoneId: zone.id,
        prepTimeMinutes: 10 + i * 2,
        storeHours: {
          create: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            dayOfWeek,
            opensAt: '00:00',
            closesAt: '24:00',
          })),
        },
      },
    });
    const product = await db.product.create({
      data: {
        merchantId: m.id,
        name: 'Sim meal',
        basePriceCentavos: BigInt(12_000 + i * 2_000),
        sku: `SIM-${randomUUID().slice(0, 8)}`,
      },
    });
    stores.push({ id: m.id, at, prepMinutes: m.prepTimeMinutes, productId: product.id });
  }

  const riders: SimRider[] = [];
  for (let i = 0; i < o.riders; i++) {
    const u = await db.user.create({ data: { phone: phone(), roles: ['rider'] } });
    const r = await db.rider.create({
      data: {
        userId: u.id,
        vehicleType: 'motorcycle',
        verificationStatus: 'approved',
        status: 'online',
        zones: { create: { zoneId: zone.id, isPrimary: true } },
      },
    });
    const pos = offset(center, (rand() - 0.5) * 4000, (rand() - 0.5) * 4000);
    riders.push({ riderId: r.id, userId: u.id, pos });
  }

  // Customers live in four neighbourhoods, so drop-offs from one store often share a route.
  const hoods = [0, 1, 2, 3].map((k) =>
    offset(center, Math.cos(k * 1.6) * 1800, Math.sin(k * 1.6) * 1800),
  );
  // Orders arrive in waves; a wave spreads over the stores.
  const plan: PlannedOrder[] = [];
  let wave = 0;
  while (plan.length < o.orders) {
    const size = Math.min(o.orders - plan.length, 3 + Math.floor(rand() * 5));
    for (let i = 0; i < size; i++) {
      const hood = hoods[Math.floor(rand() * hoods.length)] ?? center;
      plan.push({
        at: wave * WAVE_EVERY_S * 1000,
        storeIdx: Math.floor(rand() * stores.length),
        dropoff: offset(hood, (rand() - 0.5) * 600, (rand() - 0.5) * 600),
      });
    }
    wave++;
  }
  return { zone, stores, riders, plan };
}

type World = Awaited<ReturnType<typeof buildWorld>>;

async function place(db: Db, w: World, p: PlannedOrder, now: Date) {
  const store = w.stores[p.storeIdx];
  if (!store) throw new Error('sim: store index out of range');
  const u = await db.user.create({ data: { phone: phone(), roles: ['customer'] } });
  const address = await db.address.create({
    data: {
      userId: u.id,
      label: 'Home',
      recipientName: 'Sim Customer',
      phone: '+639181234567',
      line1: '1 Sim St',
      barangay: 'Sim',
      city: 'Sim City',
      province: 'Sim',
      lat: p.dropoff.lat,
      lng: p.dropoff.lng,
      isDefault: true,
    },
  });
  const cart = await db.cart.create({
    data: {
      userId: u.id,
      merchantId: store.id,
      items: { create: { productId: store.productId, quantity: 1, modifierIds: [] } },
    },
  });
  const input = createOrderInputSchema.parse({
    cartId: cart.id,
    addressId: address.id,
    paymentMethod: 'cod',
  });
  const { order } = await placeOrder(db, u.id, input, randomUUID(), now);
  const merchant = (to: 'confirmed' | 'preparing') =>
    db.$transaction((tx) =>
      transitionOrder(tx, {
        orderId: order.id,
        to,
        actor: 'merchant',
        actorUserId: null,
        ...(to === 'confirmed' ? { data: { prepTimeMinutes: store.prepMinutes } } : {}),
        now,
      }),
    );
  await merchant('confirmed');
  await merchant('preparing');
  return { orderId: order.id, readyAt: now.getTime() + store.prepMinutes * 60_000 };
}

// ---------- the run ----------

/** Expected business outcomes a simulated rider can hit (lost races, cancelled stops). */
const benign = (e: unknown) =>
  e instanceof AppError &&
  ['OFFER_UNAVAILABLE', 'CONFLICT', 'NOT_FOUND', 'INVALID_TRANSITION'].includes(e.code);

export async function runDispatchSimulation(
  deps: SimDeps,
  opts: SimOptions = {},
): Promise<SimSummary> {
  const o = { ...DEFAULTS, ...opts };
  const { db, redis } = deps;
  const rand = rng(o.seed);
  const s = await loadDispatchSettings(db);
  const w = await buildWorld(db, o, rand);
  const zoneId = w.zone.id;
  const riderIds = w.riders.map((r) => r.riderId);
  const byRiderId = new Map(w.riders.map((r) => [r.riderId, r]));
  const locDeps = { db, redis, io: null, log: { warn: () => undefined } };
  const photo = await sharp({
    create: { width: 64, height: 48, channels: 3, background: '#7a9' },
  })
    .jpeg()
    .toBuffer();

  const t0 = (opts.start ?? new Date()).getTime();
  const stepMs = o.stepSeconds * 1000;
  const readyAt = new Map<string, number>();
  const orderIds: string[] = [];
  const decisions = new Map<string, Decision>();
  const choices = { accept: 0, decline: 0, ignore: 0 };
  // Cooldown keys carry a real-time TTL; the sim expires them on the virtual clock instead.
  const coolingSince = new Map<string, number>();
  let maxConcurrentSeen = 0;
  let nextOrder = 0;
  let lastPing = -Infinity;
  let lastLog = 0;
  let t = t0;

  const pingAll = async (now: Date) => {
    for (const r of w.riders) {
      await ingestRiderLocation(
        locDeps,
        r.riderId,
        [
          {
            ...r.pos,
            heading: null,
            speedMps: null,
            accuracyM: 5,
            recordedAt: now.toISOString(),
          },
        ],
        now,
      );
    }
  };

  const done = async () => {
    if (nextOrder < w.plan.length) return false;
    const open = await db.order.count({
      where: {
        id: { in: orderIds },
        status: { notIn: ['delivered', 'failed', 'cancelled'] },
        // Escalated with no rider: handed to ops, the run is over for it.
        NOT: {
          deliveryLegs: {
            some: { delivery: { escalatedAt: { not: null }, riderId: null } },
          },
        },
      },
    });
    return open === 0;
  };

  try {
    while (t - t0 <= o.maxMinutes * 60_000) {
      const now = new Date(t);

      // 1. New orders: placed, confirmed and preparing straight away.
      while (nextOrder < w.plan.length && (w.plan[nextOrder]?.at ?? Infinity) <= t - t0) {
        const p = w.plan[nextOrder];
        nextOrder++;
        if (!p) break;
        const placed = await place(db, w, p, now);
        orderIds.push(placed.orderId);
        readyAt.set(placed.orderId, placed.readyAt);
      }

      // 2. Kitchen: food still being prepared becomes ready on time (unless a rider already
      //    holds the order; the state machine then skips `ready`).
      const cooking = await db.order.findMany({
        where: { id: { in: orderIds }, status: 'preparing' },
        select: { id: true },
      });
      for (const { id } of cooking) {
        if ((readyAt.get(id) ?? Infinity) > t) continue;
        await db.$transaction((tx) =>
          transitionOrder(tx, {
            orderId: id,
            to: 'ready',
            actor: 'merchant',
            actorUserId: null,
            now,
          }),
        );
      }

      // 3. GPS.
      if (t - lastPing >= PING_EVERY_S * 1000) {
        await pingAll(now);
        lastPing = t;
      }

      // 4. Virtual cooldowns.
      const cooling = await Promise.all(riderIds.map((id) => redis.exists(cooldownKey(id))));
      for (const [i, id] of riderIds.entries()) {
        if (!cooling[i]) {
          coolingSince.delete(id);
          continue;
        }
        const since = coolingSince.get(id) ?? t;
        coolingSince.set(id, since);
        if (t - since >= s.dispatchCooldownSeconds * 1000) {
          await redis.del(cooldownKey(id));
          coolingSince.delete(id);
        }
      }

      // 5. Dispatch.
      await dispatchTick({ db, redis }, now, { zoneId });

      // 6. Riders answer offers after a short think.
      const offers = await db.deliveryOffer.findMany({
        where: { riderId: { in: riderIds }, status: 'offered' },
        select: { id: true, riderId: true },
      });
      for (const offer of offers) {
        let d = decisions.get(offer.id);
        if (!d) {
          const roll = rand();
          const choice =
            roll < o.acceptRate
              ? 'accept'
              : roll < o.acceptRate + o.declineRate
                ? 'decline'
                : 'ignore';
          d = { choice, at: t + (2 + Math.floor(rand() * 13)) * 1000 };
          decisions.set(offer.id, d);
          choices[choice]++;
        }
        if (d.choice === 'ignore' || d.at > t) continue;
        const r = byRiderId.get(offer.riderId);
        if (!r) continue;
        try {
          if (d.choice === 'accept') await acceptOffer({ db }, r.userId, offer.id, now);
          else await declineOffer({ db, redis }, r.userId, offer.id, { reason: 'busy' }, now);
        } catch (e) {
          if (!benign(e)) throw e;
        }
      }

      // 7. Riders with jobs drive to the next stop and act on arrival.
      const load = await db.delivery.groupBy({
        by: ['riderId'],
        where: { riderId: { in: riderIds }, status: { in: [...DELIVERY_ACTIVE] } },
        _count: { _all: true },
      });
      for (const row of load) {
        maxConcurrentSeen = Math.max(maxConcurrentSeen, row._count._all);
        const r = row.riderId ? byRiderId.get(row.riderId) : undefined;
        if (r)
          await workJobs(deps, r, await activeJobs(db, r.userId), now, o.stepSeconds, {
            readyAt,
            photo,
          });
      }

      if (t - lastLog >= 5 * 60_000) {
        deps.log?.info({ minute: Math.round((t - t0) / 60_000), placed: orderIds.length }, 'sim');
        lastLog = t;
      }
      if (await done()) break;
      t += stepMs;
    }
    return await summarize(db, {
      zoneId,
      orderIds,
      riders: w.riders.length,
      virtualMinutes: Math.round((t - t0) / 60_000),
      choices,
      maxConcurrentSeen,
      maxConcurrentAllowed: s.dispatchMaxConcurrent,
    });
  } finally {
    // Leave nothing that later runs or test files could pick up.
    await db.zone.update({ where: { id: zoneId }, data: { isActive: false } });
    await db.rider.updateMany({ where: { id: { in: riderIds } }, data: { status: 'offline' } });
    await redis.zrem(LocationKeys.geo, ...riderIds);
    await redis.del(...riderIds.map(cooldownKey));
  }
}

/** One rider step: head for the next open stop of the oldest job; act when there. */
async function workJobs(
  deps: SimDeps,
  r: SimRider,
  jobs: RiderJob[],
  now: Date,
  stepSeconds: number,
  ctx: { readyAt: Map<string, number>; photo: Buffer },
): Promise<void> {
  const job = jobs[0];
  if (!job) return;
  const leg = [...job.legs]
    .sort((a, b) => a.sequence - b.sequence)
    .find((l) => l.status === 'pending' || l.status === 'arrived');
  if (!leg) return;

  if (haversineM(r.pos, leg.location) > ARRIVE_WITHIN_M) {
    r.pos = stepToward(r.pos, leg.location, RIDER_SPEED_MPS * stepSeconds);
    return;
  }
  const order = job.orders.find((x) => x.orderId === leg.orderId);
  if (!order) return;
  try {
    if (leg.kind === 'pickup') {
      if (order.status === 'rider_assigned') {
        await arriveLeg(deps, r.userId, job.deliveryId, leg.id, now);
        return;
      }
      // Wait at the counter until the food is ready.
      if ((ctx.readyAt.get(order.orderId) ?? 0) > now.getTime()) return;
      await pickupLeg(deps, r.userId, job.deliveryId, leg.id, now);
      return;
    }
    if (leg.status === 'pending') {
      await arriveLeg(deps, r.userId, job.deliveryId, leg.id, now);
      return;
    }
    const otp = order.otpRequired
      ? await deliveryCodeFor(deps.db, deps.encryptionKey, {
          id: order.orderId,
          status: order.status,
        })
      : null;
    await deliverLeg(
      deps,
      r.userId,
      job.deliveryId,
      leg.id,
      {
        fields: {
          collectedCentavos: String(order.collectCentavos),
          ...(otp ? { otp } : {}),
        },
        photo: ctx.photo,
      },
      now,
    );
  } catch (e) {
    if (!benign(e)) throw e;
  }
}

async function summarize(
  db: Db,
  a: {
    zoneId: string;
    orderIds: string[];
    riders: number;
    virtualMinutes: number;
    choices: SimSummary['riderChoices'];
    maxConcurrentSeen: number;
    maxConcurrentAllowed: number;
  },
): Promise<SimSummary> {
  const orders = await db.order.findMany({
    where: { id: { in: a.orderIds } },
    select: {
      id: true,
      status: true,
      riderId: true,
      deliveryLegs: { select: { delivery: { select: { escalatedAt: true, riderId: true } } } },
    },
  });
  const deliveries = await db.delivery.findMany({
    where: { zoneId: a.zoneId },
    select: {
      id: true,
      escalatedAt: true,
      legs: { where: { status: { not: 'skipped' } }, select: { orderId: true } },
    },
  });
  const offers = await db.deliveryOffer.findMany({
    where: { delivery: { zoneId: a.zoneId } },
    select: { id: true, status: true },
  });
  const attempts = await db.dispatchAttempt.findMany({
    where: { delivery: { zoneId: a.zoneId } },
    select: { deliveryId: true, offerId: true, endedAt: true },
  });

  const escalatedOpen = (o: (typeof orders)[number]) =>
    o.deliveryLegs.some((l) => l.delivery.escalatedAt && !l.delivery.riderId);
  const offerAttempt = new Map(attempts.filter((x) => x.offerId).map((x) => [x.offerId, x]));
  const withAttempts = new Set(attempts.map((x) => x.deliveryId));
  const gaps =
    offers.filter((of) => {
      const at = offerAttempt.get(of.id);
      return !at || (of.status !== 'offered' && !at.endedAt);
    }).length + deliveries.filter((d) => !withAttempts.has(d.id)).length;
  const count = (st: string) => offers.filter((x) => x.status === st).length;

  return {
    zoneId: a.zoneId,
    riders: a.riders,
    orders: orders.length,
    virtualMinutes: a.virtualMinutes,
    delivered: orders.filter((o) => o.status === 'delivered').length,
    escalatedOpen: orders.filter((o) => o.status !== 'delivered' && escalatedOpen(o)).length,
    unfinished: orders
      .filter((o) => o.status !== 'delivered' && !escalatedOpen(o))
      .map((o) => ({ orderId: o.id, status: o.status })),
    deliveries: deliveries.length,
    batchedDeliveries: deliveries.filter((d) => new Set(d.legs.map((l) => l.orderId)).size > 1)
      .length,
    escalations: deliveries.filter((d) => d.escalatedAt).length,
    offers: {
      total: offers.length,
      accepted: count('accepted'),
      declined: count('declined'),
      expired: count('expired'),
      other: offers.length - count('accepted') - count('declined') - count('expired'),
    },
    riderChoices: a.choices,
    attempts: attempts.length,
    attemptGaps: gaps,
    maxConcurrentSeen: a.maxConcurrentSeen,
    maxConcurrentAllowed: a.maxConcurrentAllowed,
  };
}
