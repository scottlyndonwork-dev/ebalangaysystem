/**
 * Ledger journals for an order's outcome. Amounts come from the order row (priced on the server);
 * the split follows the pricing identity: total = merchantNet + riderEarning + platformNet + donation.
 */
import type { WalletTransactionType } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { cashDueCentavos, type OrderRow } from '../orders/service.js';
import { type LedgerAccount, ownerAccount, PlatformAccount, platformAccount } from './accounts.js';
import { type JournalEntry, postJournal } from './journal.js';

const entry = (
  account: LedgerAccount,
  amount: bigint,
  type: WalletTransactionType,
  description: string,
): JournalEntry => ({ account, amountCentavos: Number(amount), type, description });

/** Entries for a delivered order. `collected` is the COD cash the rider recorded. */
export function deliveryEntries(o: OrderRow, collected: bigint): JournalEntry[] {
  const merchant = ownerAccount('merchant', o.merchantId);
  const revenue = platformAccount(PlatformAccount.REVENUE);
  const variance = platformAccount(PlatformAccount.VARIANCE);

  const due = cashDueCentavos(o);
  const deliveryShare = o.riderEarningCentavos - o.tipCentavos;
  // What the store gave up beyond commission: its own vouchers and free delivery.
  const storeFunded = o.subtotalCentavos - o.commissionCentavos - o.merchantNetCentavos;
  const promo = o.discountCentavos - storeFunded + o.pointsValueCentavos;
  const priced =
    o.subtotalCentavos +
    o.deliveryFeeCentavos +
    o.serviceFeeCentavos +
    o.smallOrderFeeCentavos +
    o.tipCentavos +
    o.donationCentavos -
    o.discountCentavos -
    o.pointsValueCentavos;
  // Item replacements never take a total below zero; the discount left unused isn't a cost.
  const unusedPromo = o.totalCentavos === 0n && priced < 0n ? -priced : 0n;
  const unexplained = o.totalCentavos - priced - unusedPromo;

  const store = (amount: bigint, type: WalletTransactionType, description: string) => ({
    ...entry(merchant, amount, type, description),
    allowOverdraft: true,
  });
  const entries = [
    // Where the money is
    entry(platformAccount(PlatformAccount.COD_RECEIVABLE), -collected, 'cod', 'COD cash collected'),
    entry(variance, collected - due, 'cod', 'COD cash over or under the amount due'),
    entry(
      platformAccount(PlatformAccount.ORDER_ESCROW),
      -(o.totalCentavos - due),
      'payment',
      'Prepaid part of the order',
    ),
    // Who it belongs to
    store(o.subtotalCentavos, 'earning', 'Item sales'),
    store(-o.commissionCentavos, 'commission', 'Platform commission'),
    store(-storeFunded, 'adjustment', 'Store-funded discounts'),
    entry(revenue, o.commissionCentavos, 'commission', 'Commission'),
    entry(
      revenue,
      o.serviceFeeCentavos + o.smallOrderFeeCentavos,
      'fee',
      'Service and small-order fees',
    ),
    entry(revenue, o.deliveryFeeCentavos - deliveryShare, 'fee', 'Platform share of delivery fee'),
    entry(
      platformAccount(PlatformAccount.PROMO_EXPENSE),
      unusedPromo - promo,
      'adjustment',
      'Platform-funded discounts and points',
    ),
    entry(
      platformAccount(PlatformAccount.DONATIONS),
      o.donationCentavos,
      'donation',
      'Gives Back round-up',
    ),
    entry(variance, unexplained, 'adjustment', 'Order total does not match its parts'),
  ];
  // Without a rider (an admin closed the order) nobody earned the delivery share.
  const earner = o.riderId ? ownerAccount('rider', o.riderId) : revenue;
  entries.push(
    entry(earner, deliveryShare, 'earning', 'Delivery earning'),
    entry(earner, o.tipCentavos, 'tip', 'Customer tip'),
  );
  return entries;
}

/**
 * Delivered: credits the store and rider, books fees, promos and the donation, and records the COD
 * cash the rider now owes. POS sales are skipped: the store was paid at its own counter.
 */
export async function postDelivery(tx: Tx, o: OrderRow, now: Date): Promise<void> {
  if (o.type === 'pos') return;
  if (o.donationCentavos > 0n) {
    await tx.donation.updateMany({
      where: { orderId: o.id, collectedAt: null },
      data: { collectedAt: now },
    });
  }
  // No collection row (an admin closed the order): no rider holds that cash, so it is a variance.
  const cod = await tx.codCollection.findUnique({
    where: { orderId: o.id },
    select: { amountCentavos: true },
  });
  await postJournal(tx, {
    key: `order:${o.id}:delivered`,
    orderId: o.id,
    entries: deliveryEntries(o, cod?.amountCentavos ?? 0n),
  });
}

/** Wallet <-> escrow. A deleted customer has no wallet to credit, so ops settle it from variance. */
function walletEntries(o: OrderRow, amount: bigint, description: string): JournalEntry[] {
  const payer = o.customerId
    ? ownerAccount('customer', o.customerId)
    : platformAccount(PlatformAccount.VARIANCE);
  const type = amount < 0n ? 'payment' : 'refund';
  return [
    entry(payer, amount, type, description),
    entry(platformAccount(PlatformAccount.ORDER_ESCROW), -amount, type, description),
  ];
}

/** Checkout: moves the wallet part of an order into escrow until it is delivered or closed. */
export async function postWalletPayment(tx: Tx, o: OrderRow): Promise<void> {
  await postJournal(tx, {
    key: `order:${o.id}:wallet`,
    orderId: o.id,
    entries: walletEntries(o, -o.walletAppliedCentavos, 'Paid from wallet'),
  });
}

/** An item change made the order cheaper than what the wallet had already paid. */
export async function postWalletExcess(
  tx: Tx,
  o: OrderRow,
  replacementId: string,
  excess: bigint,
): Promise<void> {
  await postJournal(tx, {
    key: `order:${o.id}:wallet-excess:${replacementId}`,
    orderId: o.id,
    entries: walletEntries(o, excess, 'Order became cheaper'),
  });
}

/** The platform pays for a delivery that failed after pickup; the customer paid nothing. */
export function failurePayEntries(
  o: OrderRow,
  pay: { rider: bigint; store: bigint },
): JournalEntry[] {
  const description = 'Delivery that could not be completed';
  const promo = platformAccount(PlatformAccount.PROMO_EXPENSE);
  return [
    ...(o.riderId
      ? [
          entry(ownerAccount('rider', o.riderId), pay.rider, 'earning', description),
          entry(promo, -pay.rider, 'adjustment', description),
        ]
      : []),
    entry(ownerAccount('merchant', o.merchantId), pay.store, 'adjustment', description),
    entry(promo, -pay.store, 'adjustment', description),
  ];
}

/**
 * Cancelled or failed: the wallet part goes back to the customer and, under Cancellation
 * Protection, the platform pays the store for food it already started. `failurePay` is what the
 * rider and store get at once when a delivery fails.
 */
/** Journal key of a cancelled or failed order; its store adjustment is Cancellation Protection. */
export const orderClosedKey = (orderId: string, status: 'cancelled' | 'failed') =>
  `order:${orderId}:${status}`;

export async function postOrderClosed(
  tx: Tx,
  o: OrderRow,
  status: 'cancelled' | 'failed',
  failurePay?: { rider: bigint; store: bigint },
): Promise<void> {
  const protection = status === 'cancelled' ? o.cancellationCompensationCentavos : 0n;
  await postJournal(tx, {
    key: orderClosedKey(o.id, status),
    orderId: o.id,
    entries: [
      ...walletEntries(o, o.walletAppliedCentavos, 'Order was not delivered'),
      ...(failurePay ? failurePayEntries(o, failurePay) : []),
      entry(
        ownerAccount('merchant', o.merchantId),
        protection,
        'adjustment',
        'Cancellation Protection',
      ),
      entry(
        platformAccount(PlatformAccount.PROMO_EXPENSE),
        -protection,
        'adjustment',
        'Cancellation Protection',
      ),
    ],
  });
}
