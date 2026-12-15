/**
 * Pay for orders that fail after pickup. The customer pays nothing, so the platform pays the rider
 * the delivery share (no tip) and the store its usual net. It is paid at once when the rider isn't
 * at fault and took a photo; everything else waits for an admin.
 */
import {
  type DeliveryFailReason,
  type FailurePayStatus,
  formatCentavos,
  Rooms,
  SocketEvent,
} from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { failurePayEntries } from '../ledger/order-postings.js';
import { postJournal } from '../ledger/journal.js';
import { loadFinanceSettings } from '../ledger/settings.js';
import { financeStaffUserIds } from '../payouts/service.js';
import { blockCodAfterFailure } from '../trust/cod.js';
import { loadOrder, type OrderRow } from './service.js';

const NOT_THE_RIDER: readonly DeliveryFailReason[] = [
  'customer_unreachable',
  'customer_refused',
  'wrong_address',
  'unsafe_location',
];

export interface FailureReport {
  reason: DeliveryFailReason;
  hasPhoto: boolean;
}

/** `report` is missing when ops or the system closed the order. */
export async function initialFailurePay(
  tx: Tx,
  o: OrderRow,
  report: FailureReport | undefined,
  now: Date,
): Promise<FailurePayStatus> {
  if (!report?.hasPhoto || !NOT_THE_RIDER.includes(report.reason)) return 'review';
  const s = await loadFinanceSettings(tx);
  // Too many failures in a short time: let a person look before paying more.
  const recent = await tx.order.count({
    where: {
      riderId: o.riderId,
      status: 'failed',
      failurePay: { not: null },
      failedAt: { gt: new Date(now.getTime() - s.failedDeliveryWindowDays * 86_400_000) },
    },
  });
  return recent < s.failedDeliveryAutoPayMax ? 'paid' : 'review';
}

export const failurePayAmounts = (o: OrderRow) => ({
  rider: o.riderEarningCentavos - o.tipCentavos,
  store: o.merchantNetCentavos > 0n ? o.merchantNetCentavos : 0n,
});

/** Tells ops about a case to review, or the rider and store about their money. */
export async function announceFailurePay(
  tx: Tx,
  o: OrderRow,
  pay: { rider: boolean; store: boolean },
  now: Date,
  declinedBecause?: string,
): Promise<void> {
  if (o.failurePay === 'review') {
    await writeEvent(tx, {
      event: SocketEvent.ADMIN_ORDER_ALERT,
      aggregateType: 'order',
      aggregateId: o.id,
      version: o.version,
      data: { orderId: o.id, code: o.code, status: o.status, kind: 'failed_delivery', minutes: 0 },
      rooms: [Rooms.admin()],
      occurredAt: now,
    });
    return;
  }
  const amounts = failurePayAmounts(o);
  const push = (
    userIds: string[],
    app: 'rider' | 'merchant',
    key: string,
    params: Record<string, string>,
  ) =>
    writeEvent(tx, {
      event: SocketEvent.NOTIFICATION_CREATED,
      aggregateType: 'order',
      aggregateId: o.id,
      version: o.version,
      data: {},
      rooms: [],
      push: {
        userIds,
        titleKey: `notifications:${key}.title`,
        bodyKey: `notifications:${key}.body`,
        params: { code: o.code, ...params },
        category: 'wallet',
        app,
        dedupeKey: `order:${o.id}:failure-pay:${app}`,
      },
      occurredAt: now,
    });
  if (o.riderId) {
    const { userId } = await tx.rider.findUniqueOrThrow({
      where: { id: o.riderId },
      select: { userId: true },
    });
    if (pay.rider) {
      const amount = formatCentavos(Number(amounts.rider));
      await push([userId], 'rider', 'failedDeliveryPaid', { amount });
    } else {
      const reason = declinedBecause ?? '';
      await push([userId], 'rider', 'failedDeliveryDeclined', { reason });
    }
  }
  if (pay.store && amounts.store > 0n) {
    const amount = formatCentavos(Number(amounts.store));
    const staff = await financeStaffUserIds(tx, o.merchantId);
    await push(staff, 'merchant', 'storeFailedDeliveryPaid', { amount });
  }
}

/** An admin looked into it: pays the rider, the store, both or neither. */
export async function decideFailurePay(
  tx: Tx,
  orderId: string,
  pay: { rider: boolean; store: boolean; note: string },
  now = new Date(),
): Promise<OrderRow> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  const found = await tx.order.findUnique({
    where: { id: orderId },
    select: { failurePay: true },
  });
  if (!found?.failurePay) throw new AppError('NOT_FOUND', 'Failed delivery not found');
  if (found.failurePay !== 'review') {
    throw new AppError('CONFLICT', 'This failed delivery was already decided', {
      status: found.failurePay,
    });
  }
  await tx.order.update({
    where: { id: orderId },
    data: {
      failurePay: pay.rider || pay.store ? 'paid' : 'declined',
      // Not paying the rider means their reason wasn't accepted, so it can't count against the
      // customer. cancel_reason keeps what they reported.
      ...(pay.rider ? {} : { failureReason: 'other' }),
    },
  });
  const o = await loadOrder(tx, { id: orderId });
  await announceFailurePay(tx, o, pay, now, pay.note);
  await blockCodAfterFailure(tx, o, now);
  const amounts = failurePayAmounts(o);
  await postJournal(tx, {
    key: `order:${o.id}:failure-pay`,
    orderId: o.id,
    entries: failurePayEntries(o, {
      rider: pay.rider ? amounts.rider : 0n,
      store: pay.store ? amounts.store : 0n,
    }),
  });
  return o;
}
