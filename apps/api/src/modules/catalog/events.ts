import { Rooms, SocketEvent } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { writeEvent } from '../../lib/outbox.js';
import { availabilityOf, profileInclude } from '../merchants/service.js';
import { productInclude, toProduct } from './service.js';

/** Live updates about a store and its products, for its staff and for customers looking at it. */

const roomsOf = (merchantId: string) => [Rooms.merchant(merchantId), Rooms.store(merchantId)];

/** Above this, one "menu changed" event replaces an event per product. */
export const MAX_PRODUCT_EVENTS = 10;

/** Call once per transaction, after every change to these products and their stock. */
export async function productsChanged(
  tx: Tx,
  merchantId: string,
  productIds: readonly string[],
): Promise<void> {
  const ids = [...new Set(productIds)];
  if (!ids.length) return;
  if (ids.length > MAX_PRODUCT_EVENTS) return catalogChanged(tx, merchantId);
  // Locked in one order, so two orders for the same items can't block each other.
  const bumped = await tx.$queryRaw<{ id: string; event_version: number }[]>`
    UPDATE products p SET event_version = p.event_version + 1
    FROM (
      SELECT id FROM products WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR NO KEY UPDATE
    ) l
    WHERE p.id = l.id
    RETURNING p.id, p.event_version`;
  const rows = await tx.product.findMany({ where: { id: { in: ids } }, include: productInclude });
  const versions = new Map(bumped.map((b) => [b.id, b.event_version]));
  for (const row of rows) {
    const p = toProduct(row);
    await writeEvent(tx, {
      event: SocketEvent.PRODUCT_UPDATED,
      aggregateType: 'product',
      aggregateId: p.id,
      version: versions.get(p.id) ?? 0,
      data: {
        merchantId,
        isAvailable: p.isAvailable && row.deletedAt === null,
        isSoldOut: p.isSoldOut,
      },
      rooms: roomsOf(merchantId),
    });
  }
}

const bumpStore = (tx: Tx, merchantId: string) =>
  tx.merchant.update({
    where: { id: merchantId },
    data: { version: { increment: 1 } },
    include: profileInclude(),
  });

/** Categories, schedules, menu order, or many products at once. */
export async function catalogChanged(tx: Tx, merchantId: string): Promise<void> {
  const { version } = await bumpStore(tx, merchantId);
  await writeEvent(tx, {
    event: SocketEvent.CATALOG_CHANGED,
    aggregateType: 'merchant',
    aggregateId: merchantId,
    version,
    data: { merchantId },
    rooms: roomsOf(merchantId),
  });
}

/** Profile, hours, pause or status. */
export async function storeChanged(tx: Tx, merchantId: string): Promise<void> {
  const m = await bumpStore(tx, merchantId);
  await writeEvent(tx, {
    event: SocketEvent.STORE_UPDATED,
    aggregateType: 'merchant',
    aggregateId: merchantId,
    version: m.version,
    data: {
      isOpen: availabilityOf(m).isOpen,
      pausedUntil: m.pausedUntil?.toISOString() ?? null,
    },
    rooms: roomsOf(merchantId),
  });
}

/**
 * Orders lock stock first and then the product. Edits that touch both call this first, so the two
 * never wait for each other in a circle.
 */
export async function lockStock(tx: Tx, productIds: readonly string[]): Promise<void> {
  if (!productIds.length) return;
  await tx.$queryRaw`
    SELECT id FROM inventory_levels WHERE product_id = ANY(${[...productIds]}::uuid[])
    ORDER BY id FOR UPDATE`;
}
