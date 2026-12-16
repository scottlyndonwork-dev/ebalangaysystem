import { z } from 'zod';
import {
  incidentSeveritySchema,
  incidentTypeSchema,
  orderStatusSchema,
  prepUpdateSchema,
  ticketStatusSchema,
} from './enums.js';
import { orderActorSchema } from './order-state-machine.js';
import { basisPointsSchema, idSchema, latLngSchema, timestampSchema } from './schemas/common.js';
import { notificationSchema } from './schemas/engagement.js';
import { orderChatMessageSchema } from './schemas/order.js';
import { jobOfferSchema } from './schemas/rider.js';

/**
 * Socket events are hints, not truth: clients refetch the entity over REST when they
 * see a newer version, and refetch everything on reconnect.
 */
export const SocketEvent = {
  ORDER_UPDATED: 'order.updated',
  ORDER_PREP_UPDATED: 'order.prep_updated',
  ORDER_CHAT_MESSAGE: 'order.chat_message',
  RIDER_LOCATION: 'rider.location',
  RIDER_JOB_OFFER: 'rider.job_offer',
  RIDER_JOB_CANCELLED: 'rider.job_cancelled',
  /** Safety monitor: helmet-selfie reminder, auto-offline or "Are you okay?" (rider room). */
  RIDER_SAFETY: 'rider.safety',
  MERCHANT_NEW_ORDER: 'merchant.new_order',
  MERCHANT_ORDER_CANCELLED: 'merchant.order_cancelled',
  /** A scheduled order is due: start preparing (merchant room). */
  MERCHANT_ORDER_RELEASED: 'merchant.order_released',
  /** A menu schedule window opened or closed: refetch the menu (merchant + store rooms). */
  MERCHANT_MENU_CHANGED: 'merchant.menu_changed',
  /** Weekly Verified badge evaluation granted or revoked the badge (merchant room). */
  MERCHANT_BADGE_UPDATED: 'merchant.badge_updated',
  /** Profile, hours, pause or approval changed (merchant + store rooms). */
  STORE_UPDATED: 'store.updated',
  /** One product changed, its stock included (merchant + store rooms). */
  PRODUCT_UPDATED: 'product.updated',
  /** Categories, schedules, order or many products changed: refetch the menu (same rooms). */
  CATALOG_CHANGED: 'store.catalog_changed',
  SURGE_UPDATED: 'surge.updated',
  ADMIN_METRICS: 'admin.metrics',
  /** An order needs ops attention (e.g. no rider for too long). */
  ADMIN_ORDER_ALERT: 'admin.order_alert',
  /** A rider needs ops attention (e.g. no GPS during an active delivery). */
  ADMIN_RIDER_ALERT: 'admin.rider_alert',
  /** A rider filed an incident report (admin room). */
  ADMIN_INCIDENT: 'admin.incident',
  /** The nightly ledger check found entries that don't add up (admin room). */
  ADMIN_LEDGER_ALERT: 'admin.ledger_alert',
  /** A recurring order ran: placed or skipped (customer's user room). */
  SUBSCRIPTION_RUN: 'subscription.run',
  /** A support ticket got a message or changed (requester's user room; admin room). */
  TICKET_UPDATED: 'ticket.updated',
  NOTIFICATION_CREATED: 'notification.created',
} as const;
export type SocketEvent = (typeof SocketEvent)[keyof typeof SocketEvent];

/** Client -> server control messages. Joins are auth-checked server-side. */
export const SocketCommand = {
  JOIN: 'room.join',
  LEAVE: 'room.leave',
  /** Rider app -> server: one riderLocationPingSchema ping (every ~5s); ack is RoomAck. */
  RIDER_LOCATION: 'rider.location',
} as const;
export const roomCommandSchema = z.object({ room: z.string().min(1).max(100) });
export const roomAckSchema = z.object({ ok: z.boolean(), error: z.string().optional() });
export type RoomAck = z.infer<typeof roomAckSchema>;

/** Every server -> client payload: entity id, entity version, when, and event data. */
export const socketEnvelope = <T extends z.ZodType>(data: T) =>
  z.object({
    /**
     * Id of this event (the outbox row). Delivery is at-least-once: ignore ids you have seen.
     */
    eventId: idSchema,
    /** Id of the entity the event is about (order id, rider id, ...). */
    id: idSchema,
    /** Entity version after the change; drop events older than what you have. */
    version: z.number().int().nonnegative(),
    occurredAt: timestampSchema,
    data,
  });

export const socketEventSchemas = {
  [SocketEvent.ORDER_UPDATED]: socketEnvelope(
    z.object({
      status: orderStatusSchema,
      previousStatus: orderStatusSchema.nullable(),
      actor: orderActorSchema,
      etaAt: timestampSchema.nullable(),
    }),
  ),
  [SocketEvent.ORDER_PREP_UPDATED]: socketEnvelope(
    z.object({ prepUpdate: prepUpdateSchema, etaAt: timestampSchema.nullable() }),
  ),
  [SocketEvent.ORDER_CHAT_MESSAGE]: socketEnvelope(orderChatMessageSchema),
  [SocketEvent.RIDER_LOCATION]: socketEnvelope(
    latLngSchema.extend({
      orderId: idSchema.nullable(),
      heading: z.number().min(0).max(360).nullable(),
      etaSeconds: z.number().int().nonnegative().nullable(),
    }),
  ),
  [SocketEvent.RIDER_JOB_OFFER]: socketEnvelope(jobOfferSchema),
  [SocketEvent.RIDER_JOB_CANCELLED]: socketEnvelope(
    z.object({ deliveryId: idSchema, orderId: idSchema, reason: z.string() }),
  ),
  [SocketEvent.RIDER_SAFETY]: socketEnvelope(
    z.object({
      riderId: idSchema,
      /** Always set for helmet_reminder/auto_offline; are_you_ok carries it when a shift is open. */
      shiftId: idSchema.optional(),
      kind: z.enum(['helmet_reminder', 'auto_offline', 'are_you_ok']),
      /** Minutes online without a passed helmet selfie; for are_you_ok, minutes without moving. */
      minutes: z.number().int().nonnegative(),
      /** The delivery an are_you_ok check is about. */
      deliveryId: idSchema.optional(),
    }),
  ),
  [SocketEvent.MERCHANT_NEW_ORDER]: socketEnvelope(
    z.object({ orderId: idSchema, code: z.string(), itemCount: z.number().int().positive() }),
  ),
  [SocketEvent.MERCHANT_ORDER_CANCELLED]: socketEnvelope(
    z.object({ orderId: idSchema, reason: z.string().nullable() }),
  ),
  [SocketEvent.MERCHANT_ORDER_RELEASED]: socketEnvelope(
    z.object({ orderId: idSchema, code: z.string(), scheduledFor: timestampSchema }),
  ),
  [SocketEvent.MERCHANT_MENU_CHANGED]: socketEnvelope(
    z.object({
      merchantId: idSchema,
      changes: z.array(z.object({ scheduleId: idSchema, kind: z.enum(['start', 'end']) })),
    }),
  ),
  [SocketEvent.TICKET_UPDATED]: socketEnvelope(z.object({ status: ticketStatusSchema })),
  [SocketEvent.MERCHANT_BADGE_UPDATED]: socketEnvelope(
    z.object({ merchantId: idSchema, verifiedBadge: z.boolean(), failed: z.array(z.string()) }),
  ),
  [SocketEvent.STORE_UPDATED]: socketEnvelope(
    z.object({ isOpen: z.boolean(), pausedUntil: timestampSchema.nullable() }),
  ),
  [SocketEvent.PRODUCT_UPDATED]: socketEnvelope(
    z.object({
      merchantId: idSchema,
      isAvailable: z.boolean(),
      /** No counts here: customers get this event too. */
      isSoldOut: z.boolean(),
    }),
  ),
  [SocketEvent.CATALOG_CHANGED]: socketEnvelope(z.object({ merchantId: idSchema })),
  [SocketEvent.SURGE_UPDATED]: socketEnvelope(z.object({ surgeBps: basisPointsSchema })),
  [SocketEvent.ADMIN_METRICS]: socketEnvelope(
    z.object({
      activeOrders: z.number().int().nonnegative(),
      onlineRiders: z.number().int().nonnegative(),
      openMerchants: z.number().int().nonnegative(),
      ordersLastHour: z.number().int().nonnegative(),
    }),
  ),
  [SocketEvent.ADMIN_ORDER_ALERT]: socketEnvelope(
    z.object({
      orderId: idSchema,
      code: z.string(),
      status: orderStatusSchema,
      /**
       * no_rider: accepted without a rider too long; dispatch_failed: the widest search radius
       * timed out; otp_locked: too many wrong delivery codes; cod_mismatch: cash collected
       * differs from what was due; failed_delivery: decide whether the rider and store are paid.
       */
      kind: z.enum([
        'no_rider',
        'dispatch_failed',
        'otp_locked',
        'cod_mismatch',
        'failed_delivery',
      ]),
      minutes: z.number().int().nonnegative(),
      deliveryId: idSchema.optional(),
    }),
  ),
  [SocketEvent.ADMIN_RIDER_ALERT]: socketEnvelope(
    z.object({
      riderId: idSchema,
      deliveryId: idSchema,
      orderIds: z.array(idSchema),
      /** no_gps: pings stopped; no_response: an "Are you okay?" check went unanswered. */
      kind: z.enum(['no_gps', 'no_response']),
      /** Minutes since the last ping (or since assignment when it never pinged). */
      minutes: z.number().int().nonnegative(),
      lastSeenAt: timestampSchema.nullable(),
    }),
  ),
  [SocketEvent.ADMIN_INCIDENT]: socketEnvelope(
    z.object({
      incidentId: idSchema,
      riderId: idSchema,
      orderId: idSchema.nullable(),
      type: incidentTypeSchema,
      severity: incidentSeveritySchema,
      location: latLngSchema.nullable(),
    }),
  ),
  [SocketEvent.ADMIN_LEDGER_ALERT]: socketEnvelope(
    z.object({
      unbalancedJournals: z.number().int().nonnegative(),
      driftedWallets: z.number().int().nonnegative(),
    }),
  ),
  [SocketEvent.SUBSCRIPTION_RUN]: socketEnvelope(
    z.object({
      subscriptionOrderId: idSchema,
      orderId: idSchema.nullable(),
      skippedReason: z.string().nullable(),
      nextRunAt: timestampSchema,
    }),
  ),
  [SocketEvent.NOTIFICATION_CREATED]: socketEnvelope(notificationSchema),
} satisfies Record<SocketEvent, z.ZodType>;

export type SocketEventPayload<E extends SocketEvent> = z.infer<(typeof socketEventSchemas)[E]>;

export const Rooms = {
  user: (id: string) => `user:${id}` as const,
  order: (id: string) => `order:${id}` as const,
  /** Staff only: orders and everything else of the store. */
  merchant: (id: string) => `merchant:${id}` as const,
  /** Anyone signed in: product and store changes only, never orders. */
  store: (id: string) => `store:${id}` as const,
  rider: (id: string) => `rider:${id}` as const,
  zone: (id: string) => `zone:${id}` as const,
  admin: () => 'admin' as const,
};
export type RoomKind = keyof typeof Rooms;

export function parseRoom(room: string): { kind: RoomKind; id: string | null } | null {
  if (room === 'admin') return { kind: 'admin', id: null };
  const m = /^(user|order|merchant|store|rider|zone):([0-9a-f-]{36})$/i.exec(room);
  return m ? { kind: m[1] as RoomKind, id: m[2] ?? null } : null;
}
