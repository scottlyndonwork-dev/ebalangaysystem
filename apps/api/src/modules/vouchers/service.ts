import type {
  adminCreateVoucherInputSchema,
  createVoucherInputSchema,
  CustomerVoucher,
  MerchantVoucher,
  UpdateVoucherInput,
  Voucher,
  VoucherFunding,
  VoucherSegment,
  VoucherStats,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { Prisma, type Voucher as VoucherRow } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { isUniqueViolation } from '../orders/place.js';
import { isInSegment } from './segments.js';

export function toVoucher(v: VoucherRow): Voucher {
  const base = {
    id: v.id,
    code: v.code,
    title: v.title,
    description: v.description,
    funding: v.funding,
    merchantId: v.merchantId,
    minSpendCentavos: Number(v.minSpendCentavos),
    startsAt: v.startsAt.toISOString(),
    endsAt: v.endsAt.toISOString(),
    usageLimit: v.usageLimit,
    perUserLimit: v.perUserLimit,
    usedCount: v.usedCount,
    segment: v.segment as VoucherSegment,
    isPublic: v.isPublic,
    isActive: v.isActive,
  };
  const maxDiscountCentavos = v.maxDiscountCentavos === null ? null : Number(v.maxDiscountCentavos);
  if (v.discountType === 'fixed') {
    return { ...base, discountType: 'fixed', amountCentavos: Number(v.amountCentavos) };
  }
  if (v.discountType === 'percent') {
    return {
      ...base,
      discountType: 'percent',
      percentBps: v.percentBps ?? 0,
      maxDiscountCentavos,
    };
  }
  return { ...base, discountType: 'free_delivery', maxDiscountCentavos };
}

const NO_USES: VoucherStats = { orders: 0, customers: 0, discountCentavos: 0, salesCentavos: 0 };

/** A store's vouchers with their uses. A cancelled order deletes its redemption. */
export async function presentMerchantVouchers(
  db: Db | Tx,
  rows: VoucherRow[],
): Promise<MerchantVoucher[]> {
  if (!rows.length) return [];
  const ids = rows.map((v) => Prisma.sql`${v.id}::uuid`);
  const uses = await db.$queryRaw<
    { voucher_id: string; orders: bigint; customers: bigint; discount: bigint; sales: bigint }[]
  >`
    SELECT r.voucher_id, COUNT(*) AS orders, COUNT(DISTINCT r.user_id) AS customers,
      SUM(r.discount_centavos) AS discount, SUM(o.subtotal_centavos) AS sales
    FROM voucher_redemptions r
    JOIN orders o ON o.id = r.order_id
    WHERE r.voucher_id IN (${Prisma.join(ids)}) AND o.status <> 'cancelled'
    GROUP BY r.voucher_id`;
  const byId = new Map(
    uses.map((u) => [
      u.voucher_id,
      {
        orders: Number(u.orders),
        customers: Number(u.customers),
        discountCentavos: Number(u.discount),
        salesCentavos: Number(u.sales),
      },
    ]),
  );
  return rows.map((v) => ({ ...toVoucher(v), stats: byId.get(v.id) ?? NO_USES }));
}

export async function presentMerchantVoucher(
  db: Db | Tx,
  row: VoucherRow,
): Promise<MerchantVoucher> {
  const [v] = await presentMerchantVouchers(db, [row]);
  if (!v) throw new Error('unreachable');
  return v;
}

type NewVoucher =
  z.output<typeof createVoucherInputSchema> | z.output<typeof adminCreateVoucherInputSchema>;

export async function createVoucher(
  tx: Tx,
  req: FastifyRequest,
  b: NewVoucher,
  owner: { funding: VoucherFunding; merchantId: string | null },
): Promise<VoucherRow> {
  if (Date.parse(b.endsAt) <= Date.now()) {
    throw new AppError('VALIDATION_FAILED', 'The voucher would already be over', {
      field: 'endsAt',
    });
  }
  const cap = b.discountType === 'fixed' ? null : b.maxDiscountCentavos;
  const v = await tx.voucher
    .create({
      data: {
        ...owner,
        code: b.code,
        title: b.title,
        description: b.description,
        discountType: b.discountType,
        amountCentavos: b.discountType === 'fixed' ? BigInt(b.amountCentavos) : null,
        percentBps: b.discountType === 'percent' ? b.percentBps : null,
        maxDiscountCentavos: cap === null ? null : BigInt(cap),
        minSpendCentavos: BigInt(b.minSpendCentavos),
        startsAt: new Date(b.startsAt),
        endsAt: new Date(b.endsAt),
        usageLimit: b.usageLimit,
        perUserLimit: b.perUserLimit,
        segment: b.segment,
        isPublic: b.isPublic,
        createdById: req.auth?.userId ?? null,
      },
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new AppError('CONFLICT', 'This code is already taken');
      throw err;
    });
  await writeAudit(tx, req, {
    action: 'voucher.create',
    targetType: 'voucher',
    targetId: v.id,
    merchantId: v.merchantId ?? undefined,
    metadata: { code: v.code, funding: v.funding, discountType: v.discountType },
  });
  return v;
}

/** `where` limits who may change it: a store only touches vouchers it pays for. */
export async function updateVoucher(
  tx: Tx,
  req: FastifyRequest,
  id: string,
  b: UpdateVoucherInput,
  where: { merchantId?: string; funding?: VoucherFunding } = {},
): Promise<VoucherRow> {
  await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${id}::uuid FOR UPDATE`;
  const v = await tx.voucher.findFirst({ where: { ...where, id } });
  if (!v) throw new AppError('NOT_FOUND', 'Voucher not found');
  if (b.endsAt && Date.parse(b.endsAt) <= v.startsAt.getTime()) {
    throw new AppError('VALIDATION_FAILED', 'Must end after it starts', { field: 'endsAt' });
  }
  if (b.usageLimit && b.usageLimit < v.usedCount) {
    throw new AppError('VALIDATION_FAILED', 'Already used more often than that', {
      field: 'usageLimit',
      usedCount: v.usedCount,
    });
  }
  const saved = await tx.voucher.update({
    where: { id },
    data: { ...b, ...(b.endsAt ? { endsAt: new Date(b.endsAt) } : {}) },
  });
  await writeAudit(tx, req, {
    action: 'voucher.update',
    targetType: 'voucher',
    targetId: id,
    merchantId: v.merchantId ?? undefined,
    metadata: { ...b },
  });
  return saved;
}

/** Public vouchers running now, with whether this customer can use each. */
export async function customerVouchers(
  db: Db,
  userId: string,
  q: { merchantId?: string; cursor?: string; limit: number },
  now = new Date(),
): Promise<{ items: CustomerVoucher[]; nextCursor: string | null }> {
  const rows = await db.voucher.findMany({
    where: {
      isPublic: true,
      isActive: true,
      startsAt: { lte: now },
      endsAt: { gt: now },
      AND: [
        { OR: [{ usageLimit: null }, { usedCount: { lt: db.voucher.fields.usageLimit } }] },
        q.merchantId
          ? { OR: [{ merchantId: null }, { merchantId: q.merchantId }] }
          : { merchantId: null },
      ],
      ...(q.cursor ? { id: { lt: q.cursor } } : {}),
    },
    orderBy: { id: 'desc' },
    take: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  const used = await db.voucherRedemption.groupBy({
    by: ['voucherId'],
    where: { userId, voucherId: { in: page.map((v) => v.id) } },
    _count: true,
  });
  const uses = new Map(used.map((u) => [u.voucherId, u._count]));
  // At most two scopes (platform, one store) times five groups.
  const groups = new Map<string, boolean>();
  const items: CustomerVoucher[] = [];
  for (const v of page) {
    const segment = v.segment as VoucherSegment;
    const key = `${segment}|${v.merchantId ?? ''}`;
    const member = groups.get(key) ?? (await isInSegment(db, userId, segment, v.merchantId, now));
    groups.set(key, member);
    let reason: string | null = null;
    if ((uses.get(v.id) ?? 0) >= v.perUserLimit) reason = 'VOUCHER_USER_LIMIT';
    else if (!member) {
      reason = segment === 'new_customers' ? 'VOUCHER_NEW_USERS_ONLY' : 'VOUCHER_NOT_ELIGIBLE';
    }
    items.push({ voucher: toVoucher(v), eligible: reason === null, reason });
  }
  return { items, nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null };
}
