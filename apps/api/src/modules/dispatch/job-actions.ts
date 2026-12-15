/**
 * What a rider does on a job, stop by stop: arrive, pick up (decides the delivery code), deliver
 * (photo proof, code check, COD cash) and fail. Every order status change still goes through
 * transitionOrder; leg and delivery status follow from it (syncDeliveryLegs).
 */
import { randomInt } from 'node:crypto';
import {
  deliverLegFieldsSchema,
  type DeliveryProofType,
  failLegFieldsSchema,
  type OrderStatus,
  Rooms,
  type RiderJob,
  SocketEvent,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { decrypt, encrypt, safeEqual } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { renderEvidencePhoto } from '../../lib/image.js';
import { writeEvent } from '../../lib/outbox.js';
import { objectKey, type Storage } from '../../lib/storage.js';
import { cashDueCentavos } from '../orders/service.js';
import { failurePayAmounts } from '../orders/failure-pay.js';
import { transitionOrder } from '../orders/transitions.js';
import { lockOrders } from './engine.js';
import { jobInclude, loadJob, toRiderJob } from './job.js';
import { DELIVERY_ACTIVE } from './legs.js';
import { riderOf } from './offers.js';
import { type DispatchSettings, loadDispatchSettings } from './settings.js';

export interface JobActionDeps {
  db: Db;
  storage: Storage;
  /** DATA_ENCRYPTION_KEY: delivery codes are stored encrypted. */
  encryptionKey: string;
}

/** A multipart proof form: text fields plus the photo, if one was attached. */
export interface ProofForm {
  fields: Record<string, string>;
  photo: Buffer | null;
}

const OTP_DIGITS = 4;
/** The rider is carrying the order: the code is visible to the customer, failure is allowed. */
const CARRYING: readonly OrderStatus[] = ['picked_up', 'on_the_way', 'rider_nearby'];
const otpAad = (legId: string) => `delivery-otp:${legId}`;

const legSelect = {
  id: true,
  kind: true,
  status: true,
  orderId: true,
  otpEnc: true,
  otpAttempts: true,
  order: {
    select: {
      id: true,
      code: true,
      status: true,
      version: true,
      paymentMethod: true,
      totalCentavos: true,
      walletAppliedCentavos: true,
      riderEarningCentavos: true,
      customerId: true,
      contactless: true,
      deliveryOtpRequired: true,
    },
  },
} as const;

/** A stop on a job the rider holds (404 otherwise). */
async function riderLeg(db: Db | Tx, riderId: string, deliveryId: string, legId: string) {
  const leg = await db.deliveryLeg.findFirst({
    where: { id: legId, deliveryId, delivery: { riderId } },
    select: legSelect,
  });
  if (!leg) throw new AppError('NOT_FOUND', 'Stop not found');
  return leg;
}
type Leg = Awaited<ReturnType<typeof riderLeg>>;

function expectKind(leg: Leg, kind: 'pickup' | 'dropoff') {
  if (leg.kind !== kind) {
    throw new AppError('VALIDATION_FAILED', `This is not a ${kind} stop`, { field: 'legId' });
  }
  if (leg.status === 'skipped') throw new AppError('CONFLICT', 'This stop was cancelled');
}

function parseFields<T extends z.ZodType>(schema: T, fields: Record<string, string>): z.infer<T> {
  const r = schema.safeParse(fields);
  if (!r.success) {
    throw new AppError('VALIDATION_FAILED', 'Invalid request', {
      issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data;
}

const step = (tx: Tx, orderId: string, to: OrderStatus, userId: string, now: Date) =>
  transitionOrder(tx, { orderId, to, actor: 'rider', actorUserId: userId, now });

const job = async (db: Db, deliveryId: string) => toRiderJob(await loadJob(db, deliveryId));

// ---------- reads ----------

/** The rider's live jobs (bounded by the concurrency cap). */
export async function activeJobs(db: Db, userId: string): Promise<RiderJob[]> {
  const rider = await riderOf(db, userId);
  const rows = await db.delivery.findMany({
    where: { riderId: rider.id, status: { in: [...DELIVERY_ACTIVE] } },
    orderBy: { assignedAt: 'asc' },
    include: jobInclude,
  });
  return rows.map(toRiderJob);
}

export async function riderJob(db: Db, userId: string, deliveryId: string): Promise<RiderJob> {
  const rider = await riderOf(db, userId);
  const owned = await db.delivery.count({ where: { id: deliveryId, riderId: rider.id } });
  if (!owned) throw new AppError('NOT_FOUND', 'Job not found');
  return job(db, deliveryId);
}

/** The hand-over code for the customer's own order view; null when none applies. */
export async function deliveryCodeFor(
  db: Db,
  encryptionKey: string,
  order: { id: string; status: OrderStatus },
): Promise<string | null> {
  if (!CARRYING.includes(order.status)) return null;
  const leg = await db.deliveryLeg.findFirst({
    where: { orderId: order.id, kind: 'dropoff', status: { in: ['pending', 'arrived'] } },
    orderBy: { id: 'desc' },
    select: { id: true, otpEnc: true },
  });
  return leg?.otpEnc ? decrypt(encryptionKey, leg.otpEnc, otpAad(leg.id)) : null;
}

// ---------- arrive / pick up ----------

/** Pickup stop: rider_at_merchant. Drop-off stop: rider_nearby ("arrived at customer"). */
export async function arriveLeg(
  deps: JobActionDeps,
  userId: string,
  deliveryId: string,
  legId: string,
  now = new Date(),
): Promise<RiderJob> {
  const { db } = deps;
  const rider = await riderOf(db, userId);
  await db.$transaction(async (tx) => {
    const first = await riderLeg(tx, rider.id, deliveryId, legId);
    await lockOrders(tx, [first.orderId]);
    const leg = await riderLeg(tx, rider.id, deliveryId, legId);
    if (leg.status === 'skipped') throw new AppError('CONFLICT', 'This stop was cancelled');
    if (leg.status !== 'pending') return; // a retried tap
    const { id: orderId, status } = leg.order;
    if (leg.kind === 'pickup') {
      await step(tx, orderId, 'rider_at_merchant', userId, now);
      return;
    }
    if (status === 'picked_up') await step(tx, orderId, 'on_the_way', userId, now);
    // The geofence may already have moved the order to rider_nearby.
    if (status !== 'rider_nearby') await step(tx, orderId, 'rider_nearby', userId, now);
    await tx.deliveryLeg.update({
      where: { id: leg.id },
      data: { status: 'arrived', arrivedAt: now },
    });
  });
  return job(db, deliveryId);
}

/** Does this order need a hand-over code? Decided once, at pickup. */
async function needsOtp(tx: Tx, o: Leg['order'], s: DispatchSettings, now: Date) {
  if (o.deliveryOtpRequired) return true;
  if (o.totalCentavos >= BigInt(s.dispatchOtpThresholdCentavos)) return true;
  if (!o.customerId) return false;
  const failed = await tx.order.count({
    where: {
      customerId: o.customerId,
      status: 'failed',
      createdAt: { gte: new Date(now.getTime() - s.dispatchOtpLookbackDays * 86_400_000) },
    },
  });
  return failed >= s.dispatchOtpFailedDeliveries;
}

/**
 * Picked up and on the way in one step. When the order needs a delivery code, it is stored
 * encrypted on the drop-off stop and sent to the customer (push + SMS).
 */
export async function pickupLeg(
  deps: JobActionDeps,
  userId: string,
  deliveryId: string,
  legId: string,
  now = new Date(),
): Promise<RiderJob> {
  const { db } = deps;
  const rider = await riderOf(db, userId);
  const s = await loadDispatchSettings(db);
  await db.$transaction(async (tx) => {
    const first = await riderLeg(tx, rider.id, deliveryId, legId);
    await lockOrders(tx, [first.orderId]);
    const leg = await riderLeg(tx, rider.id, deliveryId, legId);
    expectKind(leg, 'pickup');
    if (leg.status === 'completed') return;
    const o = leg.order;
    if (o.status === 'rider_assigned') await step(tx, o.id, 'rider_at_merchant', userId, now);

    const otp = await needsOtp(tx, o, s, now);
    await transitionOrder(tx, {
      orderId: o.id,
      to: 'picked_up',
      actor: 'rider',
      actorUserId: userId,
      now,
      ...(otp && !o.deliveryOtpRequired ? { data: { deliveryOtpRequired: true } } : {}),
    });
    const onTheWay = await step(tx, o.id, 'on_the_way', userId, now);
    if (!otp) return;

    const dropoff = await tx.deliveryLeg.findFirst({
      where: { deliveryId, orderId: o.id, kind: 'dropoff' },
      select: { id: true },
    });
    if (!dropoff) return;
    const code = String(randomInt(0, 10 ** OTP_DIGITS)).padStart(OTP_DIGITS, '0');
    await tx.deliveryLeg.update({
      where: { id: dropoff.id },
      data: { otpEnc: encrypt(deps.encryptionKey, code, otpAad(dropoff.id)), otpAttempts: 0 },
    });
    if (o.customerId) {
      // Push-only row (no rooms): the code never goes over the order socket rooms.
      await writeEvent(tx, {
        event: SocketEvent.ORDER_UPDATED,
        aggregateType: 'order',
        aggregateId: o.id,
        version: onTheWay.version,
        data: {},
        rooms: [],
        push: {
          userIds: [o.customerId],
          titleKey: 'notifications:deliveryCode.title',
          bodyKey: 'notifications:deliveryCode.body',
          smsKey: 'notifications:deliveryCode.sms',
          params: { code: o.code, otp: code },
          category: 'order',
          app: 'customer',
          dedupeKey: `order:${o.id}:delivery-code`,
        },
        occurredAt: now,
      });
    }
  });
  return job(db, deliveryId);
}

// ---------- deliver / fail ----------

async function orderAlert(
  tx: Tx,
  o: Leg['order'],
  deliveryId: string,
  kind: 'otp_locked' | 'cod_mismatch',
  now: Date,
) {
  await writeEvent(tx, {
    event: SocketEvent.ADMIN_ORDER_ALERT,
    aggregateType: 'order',
    aggregateId: o.id,
    version: o.version,
    data: { orderId: o.id, code: o.code, status: o.status, kind, minutes: 0, deliveryId },
    rooms: [Rooms.admin()],
    occurredAt: now,
  });
}

/**
 * Checks the hand-over code in its own transaction so a wrong try is counted even though the
 * request fails. The last allowed wrong try locks the stop and alerts ops.
 */
async function checkOtp(
  deps: JobActionDeps,
  leg: Leg,
  deliveryId: string,
  otp: string | undefined,
  s: DispatchSettings,
  now: Date,
): Promise<void> {
  if (!otp) throw new AppError('VALIDATION_FAILED', 'Enter the delivery code', { field: 'otp' });
  const max = s.dispatchOtpMaxAttempts;
  const res = await deps.db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM delivery_legs WHERE id = ${leg.id}::uuid FOR UPDATE`;
    const cur = await tx.deliveryLeg.findUniqueOrThrow({
      where: { id: leg.id },
      select: { otpEnc: true, otpAttempts: true },
    });
    if (!cur.otpEnc) return { ok: true, remaining: max };
    if (cur.otpAttempts >= max) return { ok: false, remaining: 0 };
    if (safeEqual(decrypt(deps.encryptionKey, cur.otpEnc, otpAad(leg.id)), otp)) {
      return { ok: true, remaining: max - cur.otpAttempts };
    }
    const attempts = cur.otpAttempts + 1;
    await tx.deliveryLeg.update({ where: { id: leg.id }, data: { otpAttempts: attempts } });
    if (attempts === max) await orderAlert(tx, leg.order, deliveryId, 'otp_locked', now);
    return { ok: false, remaining: max - attempts };
  });
  if (!res.ok) {
    throw new AppError(
      'OTP_INVALID',
      res.remaining ? 'Wrong delivery code' : 'Too many wrong codes; support has been alerted',
      { remaining: res.remaining, locked: res.remaining === 0 },
    );
  }
}

/** Stores the proof photo; returns its private key. */
async function storeProof(deps: JobActionDeps, deliveryId: string, photo: Buffer) {
  const image = await renderEvidencePhoto(photo);
  const key = objectKey(`deliveries/${deliveryId}/proofs`, 'webp');
  await deps.storage.put('private', key, image, 'image/webp');
  return key;
}

/** Runs `fn`; if it throws, the just-uploaded photo is removed (best effort). */
async function withPhoto<T>(deps: JobActionDeps, key: string | null, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (err) {
    if (key) await deps.storage.remove('private', [key]).catch(() => undefined);
    throw err;
  }
}

/**
 * Hands the order over. Photo required (contactless orders: photo of the drop spot); the code
 * when one was issued; for COD the cash actually received, with a note when it differs from
 * what was due (recorded as received, ops alerted).
 */
export async function deliverLeg(
  deps: JobActionDeps,
  userId: string,
  deliveryId: string,
  legId: string,
  form: ProofForm,
  now = new Date(),
): Promise<RiderJob> {
  const { db } = deps;
  const rider = await riderOf(db, userId);
  const s = await loadDispatchSettings(db);
  const pre = await riderLeg(db, rider.id, deliveryId, legId);
  expectKind(pre, 'dropoff');
  if (pre.status === 'completed') return job(db, deliveryId);
  if (!['on_the_way', 'rider_nearby'].includes(pre.order.status)) {
    throw new AppError('INVALID_TRANSITION', 'Pick up the order first', {
      from: pre.order.status,
      to: 'delivered',
    });
  }

  const f = parseFields(deliverLegFieldsSchema, form.fields);
  if (!form.photo) throw new AppError('VALIDATION_FAILED', 'Take a photo', { field: 'photo' });
  const cod = pre.order.paymentMethod === 'cod';
  const due = cashDueCentavos(pre.order);
  if (cod && f.collectedCentavos === undefined) {
    throw new AppError('VALIDATION_FAILED', 'Enter the cash collected', {
      field: 'collectedCentavos',
    });
  }
  if (!cod && f.collectedCentavos) {
    throw new AppError('VALIDATION_FAILED', 'This order is prepaid', {
      field: 'collectedCentavos',
    });
  }
  const collected = BigInt(f.collectedCentavos ?? 0);
  const mismatch = cod && collected !== due;
  if (mismatch && !f.note) {
    throw new AppError('VALIDATION_FAILED', 'Explain the difference in cash', { field: 'note' });
  }
  if (pre.otpEnc) await checkOtp(deps, pre, deliveryId, f.otp, s, now);

  const key = await storeProof(deps, deliveryId, form.photo);
  await withPhoto(deps, key, () =>
    db.$transaction(async (tx) => {
      await lockOrders(tx, [pre.orderId]);
      const leg = await riderLeg(tx, rider.id, deliveryId, legId);
      if (leg.status !== 'pending' && leg.status !== 'arrived') {
        throw new AppError('CONFLICT', 'This stop is already closed');
      }
      const o = leg.order;
      const at = f.lat !== undefined && f.lng !== undefined ? { lat: f.lat, lng: f.lng } : {};
      const type: DeliveryProofType = o.contactless ? 'contactless_photo' : 'photo';
      await tx.deliveryProof.create({ data: { legId, type, fileKey: key, ...at, createdAt: now } });
      if (leg.otpEnc) {
        await tx.deliveryProof.create({ data: { legId, type: 'pin', ...at, createdAt: now } });
      }
      if (cod) {
        await tx.codCollection.create({
          data: {
            orderId: o.id,
            riderId: rider.id,
            amountCentavos: collected,
            dueCentavos: due,
            note: f.note ?? null,
            collectedAt: now,
          },
        });
        await tx.rider.update({
          where: { id: rider.id },
          data: { codBalanceCentavos: { increment: collected } },
        });
        if (mismatch) await orderAlert(tx, o, deliveryId, 'cod_mismatch', now);
      }
      await tx.riderShift.updateMany({
        where: { riderId: rider.id, endedAt: null },
        data: {
          deliveryCount: { increment: 1 },
          earningsCentavos: { increment: o.riderEarningCentavos },
        },
      });
      // Last: it posts the ledger journal (using the collection above) and locks shared wallets.
      await step(tx, o.id, 'delivered', userId, now);
    }),
  );
  return job(db, deliveryId);
}

/**
 * Failed delivery (after pickup only, per the state machine), with a reason and an optional photo.
 * Without a photo an admin decides whether the rider is paid.
 */
export async function failLeg(
  deps: JobActionDeps,
  userId: string,
  deliveryId: string,
  legId: string,
  form: ProofForm,
  now = new Date(),
): Promise<RiderJob> {
  const { db } = deps;
  const rider = await riderOf(db, userId);
  const pre = await riderLeg(db, rider.id, deliveryId, legId);
  if (pre.kind !== 'dropoff') {
    throw new AppError('VALIDATION_FAILED', 'This is not a dropoff stop', { field: 'legId' });
  }
  if (pre.order.status === 'failed') return job(db, deliveryId);
  if (!CARRYING.includes(pre.order.status)) {
    throw new AppError('INVALID_TRANSITION', 'Only a picked-up order can fail', {
      from: pre.order.status,
      to: 'failed',
    });
  }
  const f = parseFields(failLegFieldsSchema, form.fields);
  const reason = f.note ? `${f.reason}: ${f.note}` : f.reason;

  const key = form.photo ? await storeProof(deps, deliveryId, form.photo) : null;
  await withPhoto(deps, key, () =>
    db.$transaction(async (tx) => {
      await lockOrders(tx, [pre.orderId]);
      const leg = await riderLeg(tx, rider.id, deliveryId, legId);
      if (key) {
        const at = f.lat !== undefined && f.lng !== undefined ? { lat: f.lat, lng: f.lng } : {};
        await tx.deliveryProof.create({
          data: { legId, type: 'failed_attempt_photo', fileKey: key, ...at, createdAt: now },
        });
      }
      const failed = await transitionOrder(tx, {
        orderId: leg.orderId,
        to: 'failed',
        actor: 'rider',
        actorUserId: userId,
        reason,
        failure: { reason: f.reason, hasPhoto: key !== null },
        now,
      });
      if (failed.failurePay === 'paid') {
        await tx.riderShift.updateMany({
          where: { riderId: rider.id, endedAt: null },
          data: { earningsCentavos: { increment: failurePayAmounts(failed).rider } },
        });
      }
    }),
  );
  return job(db, deliveryId);
}
