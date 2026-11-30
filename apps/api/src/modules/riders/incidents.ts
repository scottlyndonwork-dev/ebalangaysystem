import {
  type CreateIncidentInput,
  formatManilaShort,
  type IncidentSeverity,
  type IncidentType,
  Rooms,
  type RiderIncidentView,
  SocketEvent,
} from '@ebalangay/shared';
import type { Db } from '../../db.js';
import type { RiderIncident } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { lockOrders } from '../dispatch/engine.js';
import { loadOrder, orderRooms, writeOutbox } from '../orders/service.js';
import { LIVE_ORDER_STATUSES } from '../tracking/location.js';
import { loadSafetySettings } from './safety-settings.js';

export const toRiderIncident = (i: RiderIncident): RiderIncidentView => ({
  id: i.id,
  riderId: i.riderId,
  orderId: i.orderId,
  type: i.type as IncidentType,
  severity: i.severity as IncidentSeverity,
  description: i.description,
  location: i.lat !== null && i.lng !== null ? { lat: i.lat, lng: i.lng } : null,
  status: i.status as RiderIncidentView['status'],
  createdAt: i.createdAt.toISOString(),
});

/**
 * A rider's incident report: alerts the admin room, then pushes each affected customer's ETA
 * back by the severity's delay (the named order, or every live order the rider carries).
 */
export async function reportIncident(
  db: Db,
  riderId: string,
  input: CreateIncidentInput,
  now = new Date(),
): Promise<RiderIncidentView> {
  return db.$transaction(async (tx) => {
    const live = await tx.order.findMany({
      where: {
        riderId,
        status: { in: [...LIVE_ORDER_STATUSES] },
        ...(input.orderId ? { id: input.orderId } : {}),
      },
      select: { id: true },
    });
    if (input.orderId && !live.length) {
      // Their own finished order may still be reported; anyone else's is not found.
      const own = await tx.order.findFirst({
        where: { id: input.orderId, riderId },
        select: { id: true },
      });
      if (!own) throw new AppError('NOT_FOUND', 'Order not found');
    }

    const incident = await tx.riderIncident.create({
      data: {
        riderId,
        orderId: input.orderId ?? null,
        type: input.type,
        severity: input.severity,
        description: input.description,
        lat: input.location?.lat ?? null,
        lng: input.location?.lng ?? null,
        createdAt: now,
      },
    });
    const view = toRiderIncident(incident);
    await writeEvent(tx, {
      event: SocketEvent.ADMIN_INCIDENT,
      aggregateType: 'rider_incident',
      aggregateId: incident.id,
      version: 0,
      data: {
        incidentId: incident.id,
        riderId,
        orderId: view.orderId,
        type: view.type,
        severity: view.severity,
        location: view.location,
      },
      rooms: [Rooms.admin()],
      occurredAt: now,
    });

    const delayMin = (await loadSafetySettings(tx)).safetyIncidentDelayMinutes[input.severity];
    if (!delayMin || !live.length) return view;
    const ids = live.map((o) => o.id);
    await lockOrders(tx, ids);
    for (const id of ids) {
      const o = await loadOrder(tx, { id });
      // Re-checked under the lock: delivered or reassigned meanwhile is left alone.
      if (o.riderId !== riderId || !LIVE_ORDER_STATUSES.includes(o.status)) continue;
      const base = o.etaAt && o.etaAt > now ? o.etaAt : now;
      const etaAt = new Date(base.getTime() + delayMin * 60_000);
      const updated = await tx.order.update({
        where: { id },
        data: { etaAt, version: { increment: 1 } },
        select: { version: true },
      });
      await writeOutbox(tx, {
        event: SocketEvent.ORDER_UPDATED,
        orderId: id,
        version: updated.version,
        data: {
          status: o.status,
          previousStatus: o.status,
          actor: 'rider',
          etaAt: etaAt.toISOString(),
        },
        rooms: orderRooms(o),
        ...(o.customerId
          ? {
              push: {
                userIds: [o.customerId],
                titleKey: 'notifications:deliveryDelayed.title',
                bodyKey: 'notifications:deliveryDelayed.body',
                params: { code: o.code, time: formatManilaShort(etaAt) },
                category: 'order',
                app: 'customer',
                dedupeKey: `order:${id}:delayed:${incident.id}`,
              },
            }
          : {}),
      });
    }
    return view;
  });
}
