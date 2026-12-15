import {
  type createPayoutAccountInputSchema,
  type PayoutAccount,
  type PayoutMethod,
  SocketEvent,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import type { PayoutAccount as PayoutAccountRow } from '../../generated/prisma/client.js';
import { decrypt, encrypt, hmac } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import type { FinanceSettings } from '../ledger/settings.js';

const MAX_ACCOUNTS = 5;
const METHOD_LABEL: Record<PayoutMethod, string> = { gcash: 'GCash', maya: 'Maya', bank: 'Bank' };

/** e.g. "GCash •••• 4567" */
export const destinationLabel = (
  a: Pick<PayoutAccountRow, 'method' | 'bankCode' | 'accountLast4'>,
) => `${a.bankCode ?? METHOD_LABEL[a.method as PayoutMethod]} •••• ${a.accountLast4}`;

const aad = (id: string) => `payout-account:${id}`;

export const accountNumberOf = (encryptionKey: string, a: PayoutAccountRow): string =>
  decrypt(encryptionKey, a.accountNumberEnc, aad(a.id));

export const usableFrom = (
  a: Pick<PayoutAccountRow, 'createdAt'>,
  s: Pick<FinanceSettings, 'payoutAccountCoolingHours'>,
): Date => new Date(a.createdAt.getTime() + s.payoutAccountCoolingHours * 3_600_000);

export const toPayoutAccount = (a: PayoutAccountRow, s: FinanceSettings): PayoutAccount => ({
  id: a.id,
  method: a.method as PayoutMethod,
  bankCode: a.bankCode,
  accountName: a.accountName,
  accountLast4: a.accountLast4,
  isDefault: a.isDefault,
  usableFrom: usableFrom(a, s).toISOString(),
  createdAt: a.createdAt.toISOString(),
});

export const listRiderAccounts = (db: Db | Tx, riderId: string) =>
  db.payoutAccount.findMany({
    where: { riderId, deletedAt: null },
    orderBy: { id: 'asc' },
  });

/** Serializes everything that changes a rider's payout accounts or cashouts. */
export const lockRider = (tx: Tx, riderId: string) =>
  tx.$queryRaw`SELECT id FROM riders WHERE id = ${riderId}::uuid FOR UPDATE`;

/**
 * Accounts can't be edited, only added and removed, so a changed number always waits out the
 * cooling-off period. The rider is told, in case someone else is signed in as them.
 */
export async function addRiderAccount(
  tx: Tx,
  a: {
    rider: { id: string; userId: string };
    input: z.output<typeof createPayoutAccountInputSchema>;
    encryptionKey: string;
    hashKey: string;
  },
): Promise<PayoutAccountRow> {
  const { rider, input } = a;
  await lockRider(tx, rider.id);
  const existing = await listRiderAccounts(tx, rider.id);
  const bankCode = input.method === 'bank' ? input.bankCode : null;
  const accountHash = hmac(
    a.hashKey,
    `payout-account:${input.method}:${bankCode ?? ''}:${input.accountNumber}`,
  );
  if (existing.some((e) => e.accountHash === accountHash)) {
    throw new AppError('CONFLICT', 'This account was already added');
  }
  if (existing.length >= MAX_ACCOUNTS) {
    throw new AppError('CONFLICT', 'Remove a payout account first', { max: MAX_ACCOUNTS });
  }
  const created = await tx.payoutAccount.create({
    data: {
      payeeType: 'rider',
      riderId: rider.id,
      method: input.method,
      bankCode,
      accountName: input.accountName,
      accountNumberEnc: '',
      accountLast4: input.accountNumber.slice(-4),
      accountHash,
      isDefault: existing.length === 0,
    },
  });
  // The ciphertext is bound to the row id, which only exists now.
  const account = await tx.payoutAccount.update({
    where: { id: created.id },
    data: { accountNumberEnc: encrypt(a.encryptionKey, input.accountNumber, aad(created.id)) },
  });
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'payout_account',
    aggregateId: account.id,
    version: 1,
    data: {},
    rooms: [],
    push: {
      userIds: [rider.userId],
      titleKey: 'notifications:payoutAccountAdded.title',
      bodyKey: 'notifications:payoutAccountAdded.body',
      params: { destination: destinationLabel(account) },
      category: 'wallet',
      app: 'rider',
      dedupeKey: `payout-account:${account.id}`,
    },
  });
  return account;
}

async function ownAccount(tx: Tx, riderId: string, id: string): Promise<PayoutAccountRow> {
  const account = await tx.payoutAccount.findFirst({ where: { id, riderId, deletedAt: null } });
  if (!account) throw new AppError('NOT_FOUND', 'Payout account not found');
  return account;
}

export async function setDefaultAccount(
  tx: Tx,
  riderId: string,
  id: string,
): Promise<PayoutAccountRow> {
  await lockRider(tx, riderId);
  await ownAccount(tx, riderId, id);
  await tx.payoutAccount.updateMany({
    where: { riderId, isDefault: true, id: { not: id } },
    data: { isDefault: false },
  });
  return tx.payoutAccount.update({ where: { id }, data: { isDefault: true } });
}

/** Wipes the number (RA 10173); the hash stays so a number reused by someone else is still seen. */
export async function removeRiderAccount(
  tx: Tx,
  riderId: string,
  id: string,
  now = new Date(),
): Promise<PayoutAccountRow> {
  await lockRider(tx, riderId);
  const account = await ownAccount(tx, riderId, id);
  const open = await tx.payout.count({
    where: { payoutAccountId: id, status: { in: ['pending', 'processing'] } },
  });
  if (open) throw new AppError('CONFLICT', 'A cashout to this account is still on its way');
  const removed = await tx.payoutAccount.update({
    where: { id },
    data: { deletedAt: now, isDefault: false, accountNumberEnc: '' },
  });
  if (account.isDefault) {
    const [next] = await listRiderAccounts(tx, riderId);
    if (next) await tx.payoutAccount.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  return removed;
}
