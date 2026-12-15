/**
 * Refunds of delivered orders. Wallet refunds settle at once; manual ones wait until ops has sent
 * the money and records its reference. The ledger moves only when the customer gets the money.
 * Every change runs under the order's row lock, so refunds can't add up to more than was paid.
 *
 * In proportion to the items refunded, the customer loses the points the order earned and, when
 * the store pays, the platform returns its commission.
 */
import {
  type AdminRefund,
  type createRefundInputSchema,
  formatCentavos,
  type Refund,
  type RefundDestination,
  type RefundFunder,
  type RefundStatus,
  SocketEvent,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { Tx } from '../../db.js';
import type { Refund as RefundRow } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import {
  type LedgerAccount,
  ownerAccount,
  PlatformAccount,
  platformAccount,
} from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';
import { loadFinanceSettings } from '../ledger/settings.js';
import { loadOrder, type OrderRow, orderRooms, writeOutbox } from '../orders/service.js';
import { itemsPaidCentavos, takeBackPoints } from '../points/earn.js';

export const toRefund = (r: RefundRow): Refund => ({
  id: r.id,
  amountCentavos: Number(r.amountCentavos),
  destination: r.destination as RefundDestination,
  status: r.status as RefundStatus,
  reason: r.reason,
  reference: r.providerRef,
  processedAt: r.processedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

export const toAdminRefund = (r: RefundRow): AdminRefund => ({
  ...toRefund(r),
  orderId: r.orderId,
  fundedBy: r.fundedBy as RefundFunder,
  note: r.note,
  requestedById: r.requestedById,
});

async function lockedOrder(tx: Tx, orderId: string): Promise<OrderRow> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  return loadOrder(tx, { id: orderId });
}

/** What the customer really paid: short COD cash lowers it, extra cash doesn't raise it. */
async function paidCentavos(tx: Tx, o: OrderRow): Promise<bigint> {
  const cod = await tx.codCollection.findUnique({
    where: { orderId: o.id },
    select: { amountCentavos: true },
  });
  if (!cod) return o.totalCentavos;
  const paid = cod.amountCentavos + o.walletAppliedCentavos;
  return paid < o.totalCentavos ? paid : o.totalCentavos;
}

async function refundedCentavos(
  tx: Tx,
  orderId: string,
  statuses: RefundStatus[],
  fundedBy?: RefundFunder,
): Promise<bigint> {
  const agg = await tx.refund.aggregate({
    where: { orderId, status: { in: statuses }, ...(fundedBy ? { fundedBy } : {}) },
    _sum: { amountCentavos: true },
  });
  return agg._sum.amountCentavos ?? 0n;
}

function funderAccount(o: OrderRow, fundedBy: RefundFunder): LedgerAccount {
  if (fundedBy === 'merchant') return ownerAccount('merchant', o.merchantId);
  if (fundedBy === 'platform') return platformAccount(PlatformAccount.PROMO_EXPENSE);
  if (!o.riderId) throw new AppError('VALIDATION_FAILED', 'This order had no rider');
  return ownerAccount('rider', o.riderId);
}

function customerAccount(o: OrderRow): LedgerAccount {
  if (!o.customerId) throw new AppError('VALIDATION_FAILED', 'This order has no customer account');
  return ownerAccount('customer', o.customerId);
}

/**
 * Share of `whole` this refund gives back. Refunds count against the items first, and it is worked
 * out from running totals, so several small refunds return the same as one big one.
 */
function shareOf(whole: bigint, o: OrderRow, refundedBefore: bigint, refundedNow: bigint): bigint {
  const items = itemsPaidCentavos(o);
  if (items <= 0n) return 0n;
  const upTo = (refunded: bigint) => (whole * (refunded < items ? refunded : items)) / items;
  return upTo(refundedNow) - upTo(refundedBefore);
}

/** A refund that just succeeded: payment status, customer notice, then the ledger. */
async function settle(tx: Tx, o: OrderRow, r: RefundRow, now: Date): Promise<void> {
  const refunded = await refundedCentavos(tx, o.id, ['succeeded']);
  const full = refunded >= (await paidCentavos(tx, o));
  await tx.order.update({
    where: { id: o.id },
    data: {
      paymentStatus: full ? 'refunded' : 'partially_refunded',
      version: { increment: 1 },
    },
  });
  const key = r.destination === 'wallet' ? 'refundToWallet' : 'refundSent';
  await writeOutbox(tx, {
    event: SocketEvent.ORDER_UPDATED,
    orderId: o.id,
    version: o.version + 1,
    data: {
      status: o.status,
      previousStatus: o.status,
      actor: 'admin',
      etaAt: o.etaAt?.toISOString() ?? null,
    },
    rooms: orderRooms(o),
    ...(o.customerId
      ? {
          push: {
            userIds: [o.customerId],
            titleKey: `notifications:${key}.title`,
            bodyKey: `notifications:${key}.body`,
            params: {
              code: o.code,
              amount: formatCentavos(Number(r.amountCentavos)),
              reference: r.providerRef ?? '',
            },
            category: 'wallet',
            app: 'customer',
            dedupeKey: `refund:${r.id}`,
          },
        }
      : {}),
  });
  const points = shareOf(BigInt(o.pointsEarned), o, refunded - r.amountCentavos, refunded);
  await takeBackPoints(tx, o, Number(points), now);

  let commission = 0n;
  if (r.fundedBy === 'merchant') {
    const byStore = await refundedCentavos(tx, o.id, ['succeeded'], 'merchant');
    commission = shareOf(o.commissionCentavos, o, byStore - r.amountCentavos, byStore);
  }
  const returned = {
    type: 'commission',
    description: `Commission returned for order ${o.code}`,
  } as const;
  const line = { type: 'refund', description: `Refund for order ${o.code}` } as const;
  await postJournal(tx, {
    key: `refund:${r.id}`,
    orderId: o.id,
    entries: [
      {
        ...line,
        account:
          r.destination === 'wallet'
            ? customerAccount(o)
            : platformAccount(PlatformAccount.CASH_CLEARING),
        amountCentavos: Number(r.amountCentavos),
      },
      {
        ...line,
        account: funderAccount(o, r.fundedBy as RefundFunder),
        amountCentavos: -Number(r.amountCentavos),
        // The store or rider owes it even if they were already paid out.
        allowOverdraft: true,
      },
      {
        ...returned,
        account: ownerAccount('merchant', o.merchantId),
        amountCentavos: Number(commission),
      },
      {
        ...returned,
        account: platformAccount(PlatformAccount.REVENUE),
        amountCentavos: -Number(commission),
      },
    ],
  });
}

export interface CreateRefundArgs {
  orderId: string;
  input: z.output<typeof createRefundInputSchema>;
  idempotencyKey: string;
  /** The admin, or null when a system flow decides. */
  requestedById: string | null;
  now?: Date;
}

/** Same key and input returns the first refund (`created: false`). */
export async function createRefund(
  tx: Tx,
  a: CreateRefundArgs,
): Promise<{ refund: RefundRow; created: boolean }> {
  const { input } = a;
  const now = a.now ?? new Date();
  const o = await lockedOrder(tx, a.orderId);
  const amount = BigInt(input.amountCentavos);
  const idempotencyKey = `${o.id}:${a.idempotencyKey}`;

  const earlier = await tx.refund.findUnique({ where: { idempotencyKey } });
  if (earlier) {
    const same =
      earlier.amountCentavos === amount &&
      earlier.destination === input.destination &&
      earlier.fundedBy === input.fundedBy &&
      earlier.reason === input.reason;
    if (same) return { refund: earlier, created: false };
    throw new AppError(
      'IDEMPOTENCY_CONFLICT',
      'This Idempotency-Key was already used for a different refund',
    );
  }

  // Undelivered orders took no cash, and their wallet part went back on its own.
  if (o.status !== 'delivered') {
    throw new AppError('CONFLICT', 'Only delivered orders can be refunded', { status: o.status });
  }
  if (o.type === 'pos') {
    throw new AppError('VALIDATION_FAILED', 'Counter sales are refunded by the store');
  }
  // Fail now rather than when the money has already been sent.
  funderAccount(o, input.fundedBy);
  const toWallet = input.destination === 'wallet';
  if (toWallet) {
    customerAccount(o);
    if (!(await loadFinanceSettings(tx)).customerWalletEnabled) {
      throw new AppError('VALIDATION_FAILED', 'Customer wallets are switched off', {
        field: 'destination',
      });
    }
  }
  const left =
    (await paidCentavos(tx, o)) - (await refundedCentavos(tx, o.id, ['pending', 'succeeded']));
  if (amount > left) {
    throw new AppError('VALIDATION_FAILED', 'More than what is left to refund', {
      field: 'amountCentavos',
      refundableCentavos: Number(left),
    });
  }

  const refund = await tx.refund.create({
    data: {
      orderId: o.id,
      amountCentavos: amount,
      destination: input.destination,
      fundedBy: input.fundedBy,
      reason: input.reason,
      note: input.note,
      status: toWallet ? 'succeeded' : 'pending',
      processedAt: toWallet ? now : null,
      idempotencyKey,
      requestedById: a.requestedById,
      createdAt: now,
    },
  });
  if (toWallet) await settle(tx, o, refund, now);
  return { refund, created: true };
}

/** The refund, still pending, with its order locked. */
async function pendingRefund(tx: Tx, id: string): Promise<{ o: OrderRow; r: RefundRow }> {
  const found = await tx.refund.findUnique({ where: { id }, select: { orderId: true } });
  if (!found?.orderId) throw new AppError('NOT_FOUND', 'Refund not found');
  const o = await lockedOrder(tx, found.orderId);
  const r = await tx.refund.findUniqueOrThrow({ where: { id } });
  if (r.status !== 'pending') {
    throw new AppError('CONFLICT', 'This refund was already closed', { status: r.status });
  }
  return { o, r };
}

/** Ops sent the money. One reference settles one refund (unique index: P2002 when reused). */
export async function completeRefund(
  tx: Tx,
  id: string,
  reference: string,
  now = new Date(),
): Promise<RefundRow> {
  const { o, r } = await pendingRefund(tx, id);
  const refund = await tx.refund.update({
    where: { id: r.id },
    data: { status: 'succeeded', providerRef: reference, processedAt: now },
  });
  await settle(tx, o, refund, now);
  return refund;
}

/** It won't be sent; the amount becomes refundable again. */
export async function failRefund(
  tx: Tx,
  id: string,
  note: string,
  now = new Date(),
): Promise<RefundRow> {
  const { r } = await pendingRefund(tx, id);
  return tx.refund.update({
    where: { id: r.id },
    data: { status: 'failed', processedAt: now, note: r.note ? `${r.note}\n${note}` : note },
  });
}
