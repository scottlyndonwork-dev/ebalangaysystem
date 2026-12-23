import {
  canMarkReady,
  type exportOrdersQuerySchema,
  manilaDateKey,
  toManilaParts,
  type MerchantOrder,
  type OrderTimelineEntry,
  SocketEvent,
  type StoreCustomer,
  type storeCustomersQuerySchema,
} from '@ebalangay/shared';
import type { z } from 'zod';
import { type Db, type Tx, withMerchantContext } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { csvFile, csvLine, pesos } from '../../lib/csv.js';
import { AppError } from '../../lib/errors.js';
import { listWhere } from './routes.js';
import {
  activeItems,
  loadOrder,
  orderInclude,
  type OrderRow,
  orderRooms,
  toMerchantOrder,
  writeOutbox,
} from './service.js';
import { transitionOrder } from './transitions.js';

/** Orders that count as "placed here": unpaid checkouts never reached the store. */
const COUNTED: Prisma.OrderWhereInput = { status: { not: 'pending_payment' } };

/**
 * The store's view of many orders with three extra queries in all (customer names, order
 * counts, riders), not three per order: the board loads dozens at once.
 */
export async function renderMany(db: Db | Tx, rows: OrderRow[]): Promise<MerchantOrder[]> {
  const first = rows[0];
  if (!first) return [];
  const customerIds = [...new Set(rows.flatMap((o) => (o.customerId ? [o.customerId] : [])))];
  const riderIds = [...new Set(rows.flatMap((o) => (o.riderId ? [o.riderId] : [])))];
  // One after another: a transaction runs one query at a time anyway.
  const users = customerIds.length
    ? await db.user.findMany({
        where: { id: { in: customerIds } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const counts = customerIds.length
    ? await db.order.groupBy({
        by: ['customerId'],
        where: { merchantId: first.merchantId, customerId: { in: customerIds }, ...COUNTED },
        _count: { _all: true },
      })
    : [];
  const riders = riderIds.length
    ? await db.rider.findMany({
        where: { id: { in: riderIds } },
        select: {
          id: true,
          plateNumber: true,
          vehicleType: true,
          user: { select: { firstName: true } },
        },
      })
    : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  const countById = new Map(counts.map((c) => [c.customerId, c._count._all]));
  const riderById = new Map(riders.map((r) => [r.id, r]));
  return rows.map((o) => {
    const u = o.customerId ? userById.get(o.customerId) : undefined;
    const r = o.riderId ? riderById.get(o.riderId) : undefined;
    return toMerchantOrder(o, {
      customerName: u ? `${u.firstName} ${u.lastName}`.trim() || null : null,
      customerFirstName: u?.firstName || null,
      customerOrderCount: (o.customerId && countById.get(o.customerId)) || 0,
      rider: r
        ? {
            id: r.id,
            firstName: r.user.firstName,
            vehicleType: r.vehicleType,
            plateNumber: r.plateNumber,
          }
        : null,
    });
  });
}

export async function renderOne(db: Db | Tx, o: OrderRow): Promise<MerchantOrder> {
  const [view] = await renderMany(db, [o]);
  if (!view) throw new Error('renderMany returned nothing');
  return view;
}

/** Status changes and prep updates, oldest first. */
export async function orderTimeline(db: Db, o: OrderRow): Promise<OrderTimelineEntry[]> {
  const [history, prep] = await Promise.all([
    db.orderStatusHistory.findMany({
      where: { orderId: o.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.orderPrepUpdate.findMany({
      where: { orderId: o.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const entries: (OrderTimelineEntry & { ms: number })[] = [
    ...history.map((h) => ({
      kind: 'status' as const,
      at: h.createdAt.toISOString(),
      ms: h.createdAt.getTime(),
      from: h.fromStatus,
      to: h.toStatus,
      actor: h.actor,
      reason: h.reason,
    })),
    ...prep.map((p) => ({
      kind: 'prep' as const,
      at: p.createdAt.toISOString(),
      ms: p.createdAt.getTime(),
      prepUpdate: p.prepUpdate,
      etaMinutes: p.etaMinutes,
    })),
  ];
  // Marked ready while a rider was already assigned: no status row says so.
  if (o.readyAt && !history.some((h) => h.toStatus === 'ready')) {
    entries.push({ kind: 'ready', at: o.readyAt.toISOString(), ms: o.readyAt.getTime() });
  }
  return entries.sort((a, b) => a.ms - b.ms).map(({ ms: _ms, ...e }) => e);
}

/**
 * "Food is ready" in one tap. Through the state machine where it can go (confirmed ->
 * preparing -> ready); once a rider is assigned the status belongs to the trip, so only the
 * ready time is recorded and the board moves the order on.
 */
export async function markReady(
  tx: Tx,
  input: { merchantId: string; orderId: string; version: number; actorUserId: string },
): Promise<OrderRow> {
  const o = await loadOrder(tx, { id: input.orderId, merchantId: input.merchantId });
  if (o.version !== input.version) {
    throw new AppError('CONFLICT', 'The order changed; refresh and try again');
  }
  const view = { status: o.status, type: o.type, readyAt: o.readyAt?.toISOString() ?? null };
  if (!canMarkReady(view)) {
    throw new AppError('INVALID_TRANSITION', 'This order cannot be marked ready now', {
      from: o.status,
      to: 'ready',
    });
  }
  const base = { orderId: o.id, actor: 'merchant' as const, actorUserId: input.actorUserId };
  if (o.status === 'confirmed' || o.status === 'preparing') {
    let current = o;
    if (current.status === 'confirmed') {
      current = await transitionOrder(tx, {
        ...base,
        to: 'preparing',
        expectedVersion: current.version,
      });
    }
    return transitionOrder(tx, { ...base, to: 'ready', expectedVersion: current.version });
  }
  const now = new Date();
  const { count } = await tx.order.updateMany({
    where: { id: o.id, version: o.version, status: o.status, readyAt: null },
    data: { readyAt: now, version: { increment: 1 } },
  });
  if (count === 0) throw new AppError('CONFLICT', 'The order changed; refresh and try again');
  const updated = await loadOrder(tx, { id: o.id });
  await writeOutbox(tx, {
    event: SocketEvent.ORDER_UPDATED,
    orderId: o.id,
    version: updated.version,
    data: {
      status: updated.status,
      previousStatus: o.status,
      actor: 'merchant',
      etaAt: updated.etaAt?.toISOString() ?? null,
    },
    rooms: orderRooms(updated),
  });
  return updated;
}

/** Rows per query while writing the CSV. */
const EXPORT_BATCH = 500;
/** One file stays small enough for a spreadsheet and one request. */
export const MAX_EXPORT_ROWS = 20_000;
const DAY_MS = 86_400_000;

/** "2026-12-21 18:05": sorts as text and every spreadsheet reads it. */
function manilaStamp(at: string): string {
  const p = toManilaParts(at);
  return `${manilaDateKey(at)} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export const ORDER_CSV_COLUMNS = [
  'code',
  'placed_at',
  'status',
  'type',
  'payment_method',
  'payment_status',
  'customer',
  'items',
  'subtotal',
  'discount',
  'delivery_fee',
  'total',
  'commission',
  'store_net',
] as const;

/** Orders as CSV, newest first, times in Manila. Over MAX_EXPORT_ROWS asks for a shorter period. */
export async function exportOrders(
  db: Db,
  merchantId: string,
  q: z.output<typeof exportOrdersQuerySchema>,
  now = new Date(),
): Promise<string> {
  const to = q.to ?? now.toISOString();
  const from = q.from ?? new Date(Date.parse(to) - 30 * DAY_MS).toISOString();
  const where: Prisma.OrderWhereInput = {
    merchantId,
    ...COUNTED,
    ...listWhere({ ...q, from, to }),
  };
  const total = await db.order.count({ where });
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('VALIDATION_FAILED', 'Too many orders for one file; pick fewer days', {
      field: 'from',
      max: MAX_EXPORT_ROWS,
      count: total,
    });
  }
  const lines = [csvLine(ORDER_CSV_COLUMNS)];
  let after: string | undefined;
  for (;;) {
    const rows = await db.order.findMany({
      where,
      include: orderInclude,
      orderBy: { id: 'desc' },
      take: EXPORT_BATCH,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    for (const o of await renderMany(db, rows)) {
      lines.push(
        csvLine([
          o.code,
          o.placedAt ? manilaStamp(o.placedAt) : null,
          o.status,
          o.type,
          o.paymentMethod,
          o.paymentStatus,
          o.customerFirstName,
          activeItems({ items: rows.find((r) => r.id === o.id)?.items ?? [] }).reduce(
            (n, i) => n + i.quantity,
            0,
          ),
          pesos(BigInt(o.pricing.subtotalCentavos)),
          pesos(BigInt(o.pricing.discountCentavos)),
          pesos(BigInt(o.pricing.deliveryFeeCentavos)),
          pesos(BigInt(o.pricing.totalCentavos)),
          pesos(BigInt(o.commissionCentavos)),
          pesos(BigInt(o.merchantNetCentavos)),
        ]),
      );
    }
    after = rows.at(-1)?.id;
    if (rows.length < EXPORT_BATCH) break;
  }
  return csvFile(lines);
}

interface CustomerRow {
  customer_id: string;
  first_name: string;
  last_name: string;
  order_count: number;
  spend: bigint;
  last_order_at: Date;
  is_follower: boolean;
  block_reason: string | null;
  blocked_at: Date | null;
}

/** Cursor = "<last order ISO>|<user id>" of the last row on the page. */
function parseCustomerCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = cursor.split('|');
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime()) || !id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AppError('VALIDATION_FAILED', 'Bad cursor', { field: 'cursor' });
  }
  return { at: date, id };
}

const initial = (s: string) => (s.trim() ? ` ${s.trim()[0]?.toUpperCase()}.` : '');

/** Everyone who ordered here, most recent order first. */
export async function storeCustomers(
  db: Db,
  merchantId: string,
  q: z.output<typeof storeCustomersQuerySchema>,
): Promise<{ items: StoreCustomer[]; nextCursor: string | null }> {
  const after = parseCustomerCursor(q.cursor);
  const filter =
    q.filter === 'followers'
      ? Prisma.sql`AND f.user_id IS NOT NULL`
      : q.filter === 'blocked'
        ? Prisma.sql`AND b.user_id IS NOT NULL`
        : Prisma.empty;
  const page = after
    ? Prisma.sql`AND (c.last_order_at, c.customer_id) < (${after.at}, ${after.id}::uuid)`
    : Prisma.empty;
  const rows = await withMerchantContext(
    db,
    merchantId,
    (tx) => tx.$queryRaw<CustomerRow[]>`
      WITH c AS (
        SELECT o.customer_id,
               count(*)::int AS order_count,
               coalesce(sum(o.subtotal_centavos) FILTER (WHERE o.status = 'delivered'), 0)::bigint
                 AS spend,
               max(o.placed_at) AS last_order_at
        FROM orders o
        WHERE o.merchant_id = ${merchantId}::uuid AND o.customer_id IS NOT NULL
          AND o.status <> 'pending_payment' AND o.placed_at IS NOT NULL
        GROUP BY o.customer_id
      )
      SELECT c.customer_id, u.first_name, u.last_name, c.order_count, c.spend, c.last_order_at,
             (f.user_id IS NOT NULL) AS is_follower, b.reason AS block_reason,
             b.created_at AS blocked_at
      FROM c
      JOIN users u ON u.id = c.customer_id
      LEFT JOIN followers f ON f.merchant_id = ${merchantId}::uuid AND f.user_id = c.customer_id
      LEFT JOIN merchant_customer_blocks b
        ON b.merchant_id = ${merchantId}::uuid AND b.user_id = c.customer_id
      WHERE true ${filter} ${page}
      ORDER BY c.last_order_at DESC, c.customer_id DESC
      LIMIT ${q.limit + 1}`,
  );
  const more = rows.length > q.limit;
  const items = rows.slice(0, q.limit).map((r): StoreCustomer => ({
    userId: r.customer_id,
    name: `${r.first_name}${initial(r.last_name)}`.trim() || '—',
    orderCount: r.order_count,
    totalSpendCentavos: Number(r.spend),
    lastOrderAt: r.last_order_at.toISOString(),
    isFollower: r.is_follower,
    blocked: r.blocked_at
      ? { reason: r.block_reason, createdAt: r.blocked_at.toISOString() }
      : null,
  }));
  const last = items.at(-1);
  return { items, nextCursor: more && last ? `${last.lastOrderAt}|${last.userId}` : null };
}
