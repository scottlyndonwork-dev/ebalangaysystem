import { DELIVERY_ORDER_TYPES, type OrderType } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { loadOrderOpsSettings } from '../orders/ops-settings.js';
import { loadDispatchSettings } from './settings.js';

/**
 * The tick looks this far past `dispatch_at` and refines it with the live travel time of the
 * nearest rider; travel times are capped at this too.
 */
export const DISPATCH_LOOKAHEAD_MINUTES = 20;

export interface ReadyInputs {
  type: OrderType;
  scheduledFor: Date | null;
  confirmedAt: Date | null;
  readyAt: Date | null;
  prepTimeMinutes: number | null;
}

export const needsRider = (type: OrderType) => DELIVERY_ORDER_TYPES.includes(type);

/**
 * When the food should be ready. Scheduled orders aim at scheduledFor minus the dispatch
 * buffer (the release worker starts the kitchen accordingly); ASAP orders at confirm + prep.
 */
export function readyEstimate(o: ReadyInputs, bufferMinutes: number, now: Date): Date {
  if (o.readyAt) return o.readyAt;
  if (o.scheduledFor) return new Date(o.scheduledFor.getTime() - bufferMinutes * 60_000);
  const from = o.confirmedAt ?? now;
  return new Date(from.getTime() + (o.prepTimeMinutes ?? 0) * 60_000);
}

/** Dispatch so the rider arrives when the food is ready: ready − travel. */
export const dispatchAtFor = (ready: Date, travelSeconds: number) =>
  new Date(ready.getTime() - travelSeconds * 1000);

/**
 * `orders.dispatch_at` for a confirmed order, using the fallback travel time; the tick refines it
 * with the real nearest rider. Called by transitionOrder (confirm) with the columns it is about
 * to write.
 */
export async function initialDispatchAt(tx: Tx, o: ReadyInputs, now: Date): Promise<Date | null> {
  if (!needsRider(o.type)) return null;
  const [ops, s] = await Promise.all([loadOrderOpsSettings(tx), loadDispatchSettings(tx)]);
  const ready = readyEstimate(o, ops.scheduledDispatchBufferMinutes, now);
  return dispatchAtFor(ready, s.dispatchFallbackTravelMinutes * 60);
}
