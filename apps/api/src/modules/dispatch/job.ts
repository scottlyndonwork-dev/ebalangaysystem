import type {
  DeliveryLegKind,
  DeliveryLegStatus,
  JobOffer,
  JobOfferOrder,
  RiderJob,
} from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cashDueCentavos } from '../orders/service.js';

export const jobInclude = {
  legs: {
    orderBy: { sequence: 'asc' },
    include: {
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
          deliveryOtpRequired: true,
          contactless: true,
          merchant: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.DeliveryInclude;
export type JobRow = Prisma.DeliveryGetPayload<{ include: typeof jobInclude }>;
type JobLeg = JobRow['legs'][number];

export const loadJob = (db: Db | Tx, deliveryId: string) =>
  db.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: jobInclude });

/** Orders still on the job (a cancelled order's legs are skipped), in stop order. */
export function jobOrders(d: JobRow): JobLeg['order'][] {
  const seen = new Map<string, JobLeg['order']>();
  for (const l of d.legs) {
    if (l.status !== 'skipped' && !seen.has(l.orderId)) seen.set(l.orderId, l.order);
  }
  return [...seen.values()];
}

/** Cash the rider will collect on this job. */
export const jobCodCentavos = (d: JobRow) =>
  jobOrders(d).reduce((n, o) => n + cashDueCentavos(o), 0n);

/** First open pickup: where candidates are searched from. */
export function firstPickup(d: JobRow): { lat: number; lng: number } | null {
  const leg = d.legs.find((l) => l.kind === 'pickup' && l.status !== 'skipped');
  return leg ? { lat: leg.lat, lng: leg.lng } : null;
}

const legOf = (d: JobRow, orderId: string, kind: string) =>
  d.legs.find((l) => l.orderId === orderId && l.kind === kind);

export function toJobOffer(d: JobRow, offer: { id: string; expiresAt: Date }): JobOffer {
  const orders = jobOrders(d);
  const items: JobOfferOrder[] = orders.map((o) => {
    const p = legOf(d, o.id, 'pickup');
    const x = legOf(d, o.id, 'dropoff');
    return {
      orderId: o.id,
      code: o.code,
      merchantName: o.merchant.name,
      pickupLocation: { lat: p?.lat ?? 0, lng: p?.lng ?? 0 },
      dropoffLocation: { lat: x?.lat ?? 0, lng: x?.lng ?? 0 },
      collectCentavos: Number(cashDueCentavos(o)),
    };
  });
  const first = items[0];
  if (!first) throw new Error(`delivery ${d.id} has no open orders`);
  return {
    offerId: offer.id,
    deliveryId: d.id,
    orderId: first.orderId,
    merchantName: first.merchantName,
    pickupLocation: first.pickupLocation,
    dropoffLocation: first.dropoffLocation,
    distanceMeters: d.distanceMeters,
    riderFeeCentavos: Number(d.riderFeeCentavos),
    collectCentavos: Number(jobCodCentavos(d)),
    expiresAt: offer.expiresAt.toISOString(),
    ...(items.length > 1 ? { orders: items } : {}),
  };
}

export function toRiderJob(d: JobRow): RiderJob {
  return {
    deliveryId: d.id,
    status: d.status,
    version: d.version,
    riderFeeCentavos: Number(d.riderFeeCentavos),
    distanceMeters: d.distanceMeters,
    legs: d.legs.map((l) => ({
      id: l.id,
      sequence: l.sequence,
      kind: l.kind as DeliveryLegKind,
      status: l.status as DeliveryLegStatus,
      orderId: l.orderId,
      location: { lat: l.lat, lng: l.lng },
      arrivedAt: l.arrivedAt?.toISOString() ?? null,
      completedAt: l.completedAt?.toISOString() ?? null,
    })),
    orders: jobOrders(d).map((o) => ({
      orderId: o.id,
      code: o.code,
      status: o.status,
      version: o.version,
      merchantName: o.merchant.name,
      collectCentavos: Number(cashDueCentavos(o)),
      otpRequired: o.deliveryOtpRequired,
      contactless: o.contactless,
    })),
  };
}
