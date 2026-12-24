import {
  type Discount,
  type DiscountFields,
  type DiscountStatus,
  discountIssues,
  type UpdateDiscountInput,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import type { Db, Tx } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';

type Row = Prisma.DiscountGetPayload<object>;
type Stats = Discount['stats'];

/** Scheduled or live discounts a store may have at once; keeps every menu lookup small. */
export const MAX_OPEN_DISCOUNTS = 50;

/** The status by the clock, so a list never lags behind the prices. */
export function discountStatus(d: Row, now = new Date()): DiscountStatus {
  if (d.status === 'cancelled' || d.status === 'ended') return d.status;
  if (d.endsAt <= now) return 'ended';
  return d.startsAt <= now ? 'live' : 'scheduled';
}

export function discountStatusWhere(
  status: DiscountStatus | undefined,
  now = new Date(),
): Prisma.DiscountWhereInput {
  const open = { status: { in: ['scheduled', 'live'] } };
  switch (status) {
    case 'scheduled':
      return { ...open, startsAt: { gt: now } };
    case 'live':
      return { ...open, startsAt: { lte: now }, endsAt: { gt: now } };
    case 'ended':
      return { OR: [{ status: 'ended' }, { ...open, endsAt: { lte: now } }] };
    case 'cancelled':
      return { status: 'cancelled' };
    default:
      return {};
  }
}

export const NO_STATS: Stats = { orders: 0, units: 0, savedCentavos: 0 };

/** Sales per discount or flash sale, leaving out cancelled orders; one store's when given. */
export async function priceCutStats(
  db: Db | Tx,
  column: 'discount_id' | 'flash_sale_event_id',
  ids: string[],
  merchantId?: string,
): Promise<Map<string, Stats>> {
  if (!ids.length) return new Map();
  const col = Prisma.raw(`oi.${column}`);
  const rows = await db.$queryRaw<{ id: string; orders: bigint; units: bigint; saved: bigint }[]>`
    SELECT ${col} AS id, COUNT(DISTINCT oi.order_id) AS orders, SUM(oi.quantity) AS units,
      SUM((oi.original_unit_price_centavos - oi.unit_price_centavos) * oi.quantity) AS saved
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE ${col} IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND o.status <> 'cancelled'
      ${merchantId ? Prisma.sql`AND o.merchant_id = ${merchantId}::uuid` : Prisma.empty}
    GROUP BY ${col}`;
  return new Map(
    rows.map((r) => [
      r.id,
      { orders: Number(r.orders), units: Number(r.units), savedCentavos: Number(r.saved) },
    ]),
  );
}

/** Names of products still in the catalog. */
export async function productNames(db: Db | Tx, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const rows = unique.length
    ? await db.product.findMany({
        where: { id: { in: unique }, deletedAt: null },
        select: { id: true, name: true },
      })
    : [];
  return new Map(rows.map((p) => [p.id, p.name]));
}

export const namedProducts = (ids: string[], names: Map<string, string>) =>
  ids.flatMap((id) => {
    const name = names.get(id);
    return name === undefined ? [] : [{ id, name }];
  });

export const toDiscount = (
  d: Row,
  extra: { stats?: Stats; names?: Map<string, string> } = {},
  now = new Date(),
): Discount => ({
  id: d.id,
  merchantId: d.merchantId,
  name: d.name,
  scope: d.scope === 'products' ? 'products' : 'store',
  productIds: d.productIds,
  products: namedProducts(d.productIds, extra.names ?? new Map()),
  percentBps: d.percentBps,
  amountCentavos: d.amountCentavos === null ? null : Number(d.amountCentavos),
  startsAt: d.startsAt.toISOString(),
  endsAt: d.endsAt.toISOString(),
  status: discountStatus(d, now),
  createdAt: d.createdAt.toISOString(),
  stats: extra.stats ?? NO_STATS,
});

/** Discounts with their sales and item names. */
export async function presentDiscounts(tx: Db | Tx, rows: Row[]): Promise<Discount[]> {
  const stats = await priceCutStats(
    tx,
    'discount_id',
    rows.map((d) => d.id),
  );
  const names = await productNames(
    tx,
    rows.flatMap((d) => d.productIds),
  );
  return rows.map((d) => toDiscount(d, { stats: stats.get(d.id), names }));
}

export async function loadDiscount(tx: Db | Tx, merchantId: string, id: string): Promise<Row> {
  const d = await tx.discount.findFirst({ where: { id, merchantId } });
  if (!d) throw new AppError('NOT_FOUND', 'Discount not found');
  return d;
}

export async function oneDiscount(tx: Tx, merchantId: string, id: string): Promise<Discount> {
  const [d] = await presentDiscounts(tx, [await loadDiscount(tx, merchantId, id)]);
  if (!d) throw new Error('unreachable');
  return d;
}

const failIssues = (v: DiscountFields) => {
  const [issue] = discountIssues(v);
  if (issue) throw new AppError('VALIDATION_FAILED', issue.message, { field: issue.path });
};

async function assertOwnProducts(tx: Tx, merchantId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const found = await tx.product.count({ where: { id: { in: ids }, merchantId, deletedAt: null } });
  if (found !== ids.length) {
    throw new AppError('VALIDATION_FAILED', 'Some items are not on your menu', {
      field: 'productIds',
    });
  }
}

const dataOf = (v: DiscountFields) => ({
  name: v.name,
  scope: v.scope,
  productIds: v.scope === 'products' ? v.productIds : [],
  percentBps: v.percentBps,
  amountCentavos: v.amountCentavos === null ? null : BigInt(v.amountCentavos),
  startsAt: new Date(v.startsAt),
  endsAt: new Date(v.endsAt),
});

export async function createDiscount(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; input: DiscountFields; userId: string; now?: Date },
): Promise<Row> {
  const { merchantId, input } = a;
  const now = a.now ?? new Date();
  failIssues(input);
  if (Date.parse(input.endsAt) <= now.getTime()) {
    throw new AppError('VALIDATION_FAILED', 'The discount would already be over', {
      field: 'endsAt',
    });
  }
  // Serialises creates per store so the cap holds.
  await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId}::uuid FOR UPDATE`;
  const open = await tx.discount.count({
    where: { merchantId, status: { in: ['scheduled', 'live'] }, endsAt: { gt: now } },
  });
  if (open >= MAX_OPEN_DISCOUNTS) {
    throw new AppError('CONFLICT', 'End some discounts before adding more', {
      max: MAX_OPEN_DISCOUNTS,
    });
  }
  await assertOwnProducts(tx, merchantId, input.productIds);
  const d = await tx.discount.create({
    data: { merchantId, ...dataOf(input), createdById: a.userId },
  });
  await writeAudit(tx, req, {
    action: 'discount.create',
    targetType: 'discount',
    targetId: d.id,
    merchantId,
    metadata: auditOf(input),
  });
  return d;
}

const auditOf = (v: DiscountFields) => ({
  scope: v.scope,
  products: v.productIds.length,
  percentBps: v.percentBps,
  amountCentavos: v.amountCentavos,
  startsAt: v.startsAt,
  endsAt: v.endsAt,
});

const LIVE_FIELDS = new Set(['name', 'endsAt']);

/** Before it starts anything can change; once live only the name and the end. */
export async function updateDiscount(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; id: string; input: UpdateDiscountInput; now?: Date },
): Promise<Row> {
  const { merchantId, id, input } = a;
  const now = a.now ?? new Date();
  await tx.$queryRaw`SELECT id FROM discounts WHERE id = ${id}::uuid FOR UPDATE`;
  const d = await loadDiscount(tx, merchantId, id);
  const status = discountStatus(d, now);
  if (status === 'ended' || status === 'cancelled') {
    throw new AppError('CONFLICT', 'This discount is over');
  }
  if (status === 'live') {
    const locked = Object.keys(input).find((k) => !LIVE_FIELDS.has(k));
    if (locked) {
      throw new AppError('CONFLICT', 'A running discount can only change its name and end', {
        field: locked,
      });
    }
  }
  const current: DiscountFields = {
    name: d.name,
    scope: d.scope === 'products' ? 'products' : 'store',
    productIds: d.productIds,
    percentBps: d.percentBps,
    amountCentavos: d.amountCentavos === null ? null : Number(d.amountCentavos),
    startsAt: d.startsAt.toISOString(),
    endsAt: d.endsAt.toISOString(),
  };
  const next: DiscountFields = { ...current, ...input };
  // Switching between a percentage and an amount: the edit names only the new one.
  if (input.percentBps != null && input.amountCentavos === undefined) next.amountCentavos = null;
  if (input.amountCentavos != null && input.percentBps === undefined) next.percentBps = null;
  if (input.scope === 'store' && input.productIds === undefined) next.productIds = [];
  failIssues(next);
  if (Date.parse(next.endsAt) <= now.getTime()) {
    throw new AppError('VALIDATION_FAILED', 'Use "End now" to stop a discount', {
      field: 'endsAt',
    });
  }
  if (status === 'scheduled' && Date.parse(next.startsAt) < now.getTime() - 60_000) {
    throw new AppError('VALIDATION_FAILED', 'The start is in the past', { field: 'startsAt' });
  }
  if (input.productIds) await assertOwnProducts(tx, merchantId, next.productIds);
  const updated = await tx.discount.update({ where: { id }, data: dataOf(next) });
  await writeAudit(tx, req, {
    action: 'discount.update',
    targetType: 'discount',
    targetId: id,
    merchantId,
    metadata: { changed: Object.keys(input), ...auditOf(next) },
  });
  return updated;
}

/** A live discount ends now (orders keep their price); one that hasn't started is cancelled. */
export async function stopDiscount(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; id: string; now?: Date },
): Promise<void> {
  const now = a.now ?? new Date();
  await tx.$queryRaw`SELECT id FROM discounts WHERE id = ${a.id}::uuid FOR UPDATE`;
  const d = await loadDiscount(tx, a.merchantId, a.id);
  const status = discountStatus(d, now);
  if (status === 'ended' || status === 'cancelled') {
    throw new AppError('CONFLICT', 'This discount is over');
  }
  await tx.discount.update({
    where: { id: a.id },
    // A live one ends here and now, so prices change at once.
    data:
      status === 'live'
        ? { status: 'ended', endsAt: new Date(Math.max(now.getTime(), d.startsAt.getTime() + 1)) }
        : { status: 'cancelled' },
  });
  await writeAudit(tx, req, {
    action: 'discount.stop',
    targetType: 'discount',
    targetId: a.id,
    merchantId: a.merchantId,
    metadata: { was: status },
  });
}

/** Every minute: moves the stored status along. Prices don't wait for it. */
export async function discountTick(
  db: Db,
  now = new Date(),
): Promise<{ live: number; ended: number }> {
  const ended = await db.discount.updateMany({
    where: { status: { in: ['scheduled', 'live'] }, endsAt: { lte: now } },
    data: { status: 'ended' },
  });
  const live = await db.discount.updateMany({
    where: { status: 'scheduled', startsAt: { lte: now }, endsAt: { gt: now } },
    data: { status: 'live' },
  });
  return { live: live.count, ended: ended.count };
}
