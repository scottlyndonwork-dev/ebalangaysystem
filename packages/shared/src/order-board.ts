import { type OrderStatus, type OrderType, type ValueOf, zEnum } from './enums.js';
import { canTransition } from './order-state-machine.js';

/** Columns of a store's live order board, left to right. */
export const BoardColumn = {
  NEW: 'new',
  PREPARING: 'preparing',
  READY: 'ready',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  COMPLETED: 'completed',
} as const;
export type BoardColumn = ValueOf<typeof BoardColumn>;
export const boardColumnSchema = zEnum(BoardColumn);

/** Statuses that can be on the board before it is completed. */
export const BOARD_ACTIVE_STATUSES: readonly OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'ready',
  'rider_assigned',
  'rider_at_merchant',
  'picked_up',
  'on_the_way',
  'rider_nearby',
];

const RIDER_AT_STORE: readonly OrderStatus[] = ['rider_assigned', 'rider_at_merchant'];

/**
 * Where an order goes on the board; null = not on it (unpaid, cancelled, failed). A rider can
 * be assigned while the kitchen is still working, so those orders stay in Preparing until the
 * food is marked ready.
 */
export function boardColumnOf(o: {
  status: OrderStatus;
  readyAt: string | null;
}): BoardColumn | null {
  switch (o.status) {
    case 'placed':
      return 'new';
    case 'confirmed':
    case 'preparing':
      return 'preparing';
    case 'ready':
      return 'ready';
    case 'rider_assigned':
    case 'rider_at_merchant':
      return o.readyAt ? 'ready' : 'preparing';
    case 'picked_up':
    case 'on_the_way':
    case 'rider_nearby':
      return 'out_for_delivery';
    case 'delivered':
      return 'completed';
    default:
      return null;
  }
}

/** Whether "Mark ready" applies: the kitchen is still on it. Same rule the API applies. */
export function canMarkReady(o: {
  status: OrderStatus;
  type: OrderType;
  readyAt: string | null;
}): boolean {
  if (o.status === 'confirmed' || o.status === 'preparing') return true;
  return RIDER_AT_STORE.includes(o.status) && !o.readyAt;
}

/** Whether the store may cancel now (reject is for new orders). */
export const canStoreCancel = (o: { status: OrderStatus; type: OrderType }): boolean =>
  o.status !== 'placed' && canTransition(o.status, 'cancelled', 'merchant', { orderType: o.type });

/** Items can still be swapped: the food hasn't left the store. */
export const REPLACEMENT_STATUSES: readonly OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'ready',
];
export const canOfferReplacement = (o: { status: OrderStatus }): boolean =>
  REPLACEMENT_STATUSES.includes(o.status);

/** "Being packed", "Almost ready"...: only while the store is working on it. */
export const PREP_UPDATE_STATUSES: readonly OrderStatus[] = ['confirmed', 'preparing', 'ready'];
export const canSendPrepUpdate = (o: { status: OrderStatus }): boolean =>
  PREP_UPDATE_STATUSES.includes(o.status);
