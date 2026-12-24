import type {
  FlashSale,
  PriceCutStats,
  FlashSaleItemsInput,
  FlashSaleStatus,
  MerchantFlashSale,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import type { Db, Tx } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { NO_STATS, namedProducts, priceCutStats, productNames } from '../discounts/service.js';

type EventRow = Prisma.FlashSaleEventGetPayload<object>;

/** The status by the clock, so a list never lags behind the prices. */
export function saleStatus(e: EventRow, now = new Date()): FlashSaleStatus {
  if (e.status === 'cancelled' || e.status === 'ended') return e.status;
  if (e.endsAt <= now) return 'ended';
  return e.startsAt <= now ? 'live' : 'scheduled';
}

/** Clock-based filter for a status. */
export function statusWhere(
  status: FlashSaleStatus | undefined,
  now = new Date(),
): Prisma.FlashSaleEventWhereInput {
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

export const toFlashSale = (e: EventRow, now = new Date()): FlashSale => ({
  id: e.id,
  merchantId: e.merchantId,
  name: e.name,
  description: e.description,
  startsAt: e.startsAt.toISOString(),
  endsAt: e.endsAt.toISOString(),
  joinBy: e.merchantId ? null : (e.joinBy ?? e.startsAt).toISOString(),
  minDiscountBps: e.minDiscountBps,
  status: saleStatus(e, now),
});

export const merchantSaleInclude = (merchantId: string) =>
  ({ merchants: { where: { merchantId } } }) satisfies Prisma.FlashSaleEventInclude;
type MerchantEventRow = Prisma.FlashSaleEventGetPayload<{
  include: ReturnType<typeof merchantSaleInclude>;
}>;

export function toMerchantFlashSale(
  e: MerchantEventRow,
  extra: { stats?: PriceCutStats; names?: Map<string, string> } = {},
): MerchantFlashSale {
  const mine = e.merchants[0];
  return {
    ...toFlashSale(e),
    items: mine
      ? {
          productIds: mine.productIds,
          discountBps: mine.discountBps,
          products: namedProducts(mine.productIds, extra.names ?? new Map()),
        }
      : null,
    stats: extra.stats ?? NO_STATS,
  };
}

/** Sales as one store sees them: its items by name and its own sales. */
export async function presentMerchantSales(
  db: Db | Tx,
  merchantId: string,
  rows: MerchantEventRow[],
): Promise<MerchantFlashSale[]> {
  const joined = rows.filter((e) => e.merchants.length > 0);
  // One after the other: inside a transaction they share a connection.
  const stats = await priceCutStats(
    db,
    'flash_sale_event_id',
    joined.map((e) => e.id),
    merchantId,
  );
  const names = await productNames(
    db,
    joined.flatMap((e) => e.merchants[0]?.productIds ?? []),
  );
  return rows.map((e) => toMerchantFlashSale(e, { stats: stats.get(e.id), names }));
}

export async function presentMerchantSale(
  db: Db | Tx,
  merchantId: string,
  row: MerchantEventRow,
): Promise<MerchantFlashSale> {
  const [sale] = await presentMerchantSales(db, merchantId, [row]);
  if (!sale) throw new Error('unreachable');
  return sale;
}

export async function loadMerchantSale(tx: Tx, merchantId: string, eventId: string) {
  const e = await tx.flashSaleEvent.findFirst({
    where: { id: eventId, OR: [{ merchantId: null }, { merchantId }] },
    include: merchantSaleInclude(merchantId),
  });
  if (!e) throw new AppError('NOT_FOUND', 'Sale not found');
  return e;
}

async function assertOwnProducts(tx: Tx, merchantId: string, ids: string[]): Promise<void> {
  const found = await tx.product.count({ where: { id: { in: ids }, merchantId, deletedAt: null } });
  if (found !== ids.length) {
    throw new AppError('VALIDATION_FAILED', 'Some items are not on your menu', {
      field: 'productIds',
    });
  }
}

/** Joins a platform sale, or changes the items of one the store is in. */
export async function setSaleItems(
  tx: Tx,
  req: FastifyRequest,
  a: { merchantId: string; eventId: string; items: FlashSaleItemsInput; now?: Date },
): Promise<MerchantEventRow> {
  const { merchantId, eventId, items } = a;
  const now = a.now ?? new Date();
  const e = await loadMerchantSale(tx, merchantId, eventId);
  const status = saleStatus(e, now);
  if (status === 'ended' || status === 'cancelled') {
    throw new AppError('CONFLICT', 'This sale is over');
  }
  const deadline = e.merchantId ? e.startsAt : (e.joinBy ?? e.startsAt);
  if (deadline <= now) {
    throw new AppError('CONFLICT', 'It is too late to change the items of this sale');
  }
  if (items.discountBps < e.minDiscountBps) {
    throw new AppError('VALIDATION_FAILED', 'This sale needs a bigger discount', {
      field: 'discountBps',
      minDiscountBps: e.minDiscountBps,
    });
  }
  await assertOwnProducts(tx, merchantId, items.productIds);
  await tx.flashSaleMerchant.upsert({
    where: { eventId_merchantId: { eventId, merchantId } },
    create: { eventId, merchantId, ...items, joinedById: req.auth?.userId ?? null },
    update: items,
  });
  await writeAudit(tx, req, {
    action: 'flash_sale.items',
    targetType: 'flash_sale',
    targetId: eventId,
    merchantId,
    metadata: { discountBps: items.discountBps, products: items.productIds.length },
  });
  return loadMerchantSale(tx, merchantId, eventId);
}

/** A live sale ends now (orders keep their price); one that hasn't started is cancelled. */
export async function stopSale(
  tx: Tx,
  req: FastifyRequest,
  eventId: string,
  merchantId: string | null,
  now = new Date(),
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM flash_sale_events WHERE id = ${eventId}::uuid FOR UPDATE`;
  const e = await tx.flashSaleEvent.findFirst({
    where: { id: eventId, ...(merchantId ? { merchantId } : {}) },
  });
  if (!e) throw new AppError('NOT_FOUND', 'Sale not found');
  const status = saleStatus(e, now);
  if (status === 'ended' || status === 'cancelled') {
    throw new AppError('CONFLICT', 'This sale is over');
  }
  await tx.flashSaleEvent.update({
    where: { id: eventId },
    data: { status: status === 'live' ? 'ended' : 'cancelled' },
  });
  await writeAudit(tx, req, {
    action: 'flash_sale.stop',
    targetType: 'flash_sale',
    targetId: eventId,
    merchantId: e.merchantId ?? undefined,
    metadata: { was: status },
  });
}

/** Every minute: moves the stored status along. Prices don't wait for it. */
export async function flashSaleTick(
  db: Db,
  now = new Date(),
): Promise<{ live: number; ended: number }> {
  const ended = await db.flashSaleEvent.updateMany({
    where: { status: { in: ['scheduled', 'live'] }, endsAt: { lte: now } },
    data: { status: 'ended' },
  });
  const live = await db.flashSaleEvent.updateMany({
    where: { status: 'scheduled', startsAt: { lte: now }, endsAt: { gt: now } },
    data: { status: 'live' },
  });
  return { live: live.count, ended: ended.count };
}
