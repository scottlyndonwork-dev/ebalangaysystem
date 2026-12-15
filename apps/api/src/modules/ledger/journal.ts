/**
 * The only runtime code that writes wallets and wallet_transactions. Every money movement is one
 * journal: signed entries (credit +, debit -) that sum to zero, also checked by a DB trigger.
 */
import { createHash } from 'node:crypto';
import { assertCentavos, type Centavos, type WalletTransactionType } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import type { WalletOwnerType } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { LedgerAccount } from './accounts.js';

export interface JournalEntry {
  account: LedgerAccount;
  /** Signed: credit positive, debit negative. Zero entries are skipped. */
  amountCentavos: Centavos;
  type: WalletTransactionType;
  description: string;
  /**
   * The owner owes this whatever their balance (e.g. a store-funded discount larger than the sale),
   * so the wallet may go negative. Never set it on money an owner asks to take out.
   */
  allowOverdraft?: boolean;
}

export interface JournalInput {
  /** Names the business event, e.g. `order:{id}:delivered`. The same key never posts twice. */
  key: string;
  entries: readonly JournalEntry[];
  orderId?: string;
  paymentId?: string;
  payoutId?: string;
}

export interface JournalResult {
  journalId: string;
  /** False when this key was already posted, or every entry was zero. */
  posted: boolean;
}

interface LockedWallet {
  id: string;
  owner_type: WalletOwnerType;
  owner_id: string;
  purpose: string;
  balance_centavos: bigint;
  held_centavos: bigint;
  allow_negative: boolean;
}

/** Stable UUID (v8) for a key, so a replay finds the journal it already posted. */
export function journalIdFor(key: string): string {
  const b = createHash('sha256').update(`ledger:${key}`).digest().subarray(0, 16);
  b.writeUInt8((b.readUInt8(6) & 0x0f) | 0x80, 6);
  b.writeUInt8((b.readUInt8(8) & 0x3f) | 0x80, 8);
  const h = b.toString('hex');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

const refOf = (a: LedgerAccount) => `${a.ownerType}:${a.ownerId}:${a.purpose}`;

/** Creates missing wallets, then row-locks them all, always in one order so journals can't deadlock. */
async function lockWallets(
  tx: Tx,
  accounts: readonly LedgerAccount[],
): Promise<Map<string, LockedWallet>> {
  const unique = [...new Map(accounts.map((a) => [refOf(a), a])).entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, a]) => a);
  const where = { OR: unique };
  const existing = await tx.wallet.findMany({
    where,
    select: { ownerType: true, ownerId: true, purpose: true },
  });
  if (existing.length < unique.length) {
    const have = new Set(existing.map(refOf));
    await tx.wallet.createMany({
      data: unique
        .filter((a) => !have.has(refOf(a)))
        .map((a) => ({ ...a, allowNegative: a.ownerType === 'platform' })),
      skipDuplicates: true,
    });
  }
  const ids = (await tx.wallet.findMany({ where, select: { id: true } })).map((w) => w.id);
  // Platform wallets sort last: they are shared by every journal, so hold them the shortest.
  const rows = await tx.$queryRaw<LockedWallet[]>`
    SELECT id, owner_type, owner_id, purpose, balance_centavos, held_centavos, allow_negative
    FROM wallets WHERE id = ANY(${ids}::uuid[])
    ORDER BY owner_type, owner_id, purpose
    FOR UPDATE`;
  return new Map(
    rows.map((r) => [
      refOf({ ownerType: r.owner_type, ownerId: r.owner_id, purpose: r.purpose }),
      r,
    ]),
  );
}

/** True if already posted. A replay must describe the same movement; otherwise the key was misused. */
async function alreadyPosted(
  tx: Tx,
  journalId: string,
  key: string,
  entries: readonly JournalEntry[],
): Promise<boolean> {
  const stored = await tx.walletTransaction.findMany({
    where: { journalId },
    select: {
      amountCentavos: true,
      type: true,
      wallet: { select: { ownerType: true, ownerId: true, purpose: true } },
    },
  });
  if (!stored.length) return false;
  const before = stored.map((s) => `${refOf(s.wallet)}|${s.type}|${s.amountCentavos}`).sort();
  const now = entries.map((e) => `${refOf(e.account)}|${e.type}|${e.amountCentavos}`).sort();
  if (before.join() !== now.join()) {
    throw new AppError(
      'IDEMPOTENCY_CONFLICT',
      `Ledger journal ${key} was already posted with other entries`,
    );
  }
  return true;
}

/**
 * Posts one balanced journal inside the caller's transaction. Safe to retry: the same key and
 * entries post once. Throws INSUFFICIENT_BALANCE when a debit would take a user wallet below its
 * held amount (unless the entry allows overdraft). Wallet rows stay locked until commit, so post as late as possible and at most one
 * journal per transaction (two could deadlock against each other).
 */
export async function postJournal(tx: Tx, input: JournalInput): Promise<JournalResult> {
  const journalId = journalIdFor(input.key);
  let sum = 0n;
  for (const e of input.entries) {
    assertCentavos(e.amountCentavos);
    sum += BigInt(e.amountCentavos);
  }
  if (sum !== 0n) throw new Error(`Ledger journal ${input.key} is unbalanced by ${sum} centavos`);

  // Credits first, so balance_after never dips below zero halfway through a journal.
  const entries = [
    ...input.entries.filter((e) => e.amountCentavos > 0),
    ...input.entries.filter((e) => e.amountCentavos < 0),
  ];
  if (!entries.length) return { journalId, posted: false };

  // Serialises posts of one key even when a mistaken replay names different wallets.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.key}, 0))`;
  if (await alreadyPosted(tx, journalId, input.key, entries)) return { journalId, posted: false };

  const wallets = await lockWallets(
    tx,
    entries.map((e) => e.account),
  );
  const changes = new Map<string, { wallet: LockedWallet; balance: bigint; overdraft: boolean }>();
  const rows = entries.map((e, i) => {
    const wallet = wallets.get(refOf(e.account));
    if (!wallet) throw new Error(`Ledger wallet ${refOf(e.account)} could not be locked`);
    const amount = BigInt(e.amountCentavos);
    const prev = changes.get(wallet.id);
    const balance = (prev?.balance ?? wallet.balance_centavos) + amount;
    const overdraft = (prev?.overdraft ?? false) || (e.allowOverdraft ?? false);
    changes.set(wallet.id, { wallet, balance, overdraft });
    return {
      journalId,
      walletId: wallet.id,
      type: e.type,
      amountCentavos: amount,
      balanceAfterCentavos: balance,
      description: e.description,
      idempotencyKey: `${input.key}#${i}`,
      orderId: input.orderId ?? null,
      paymentId: input.paymentId ?? null,
      payoutId: input.payoutId ?? null,
    };
  });

  for (const { wallet, balance, overdraft } of changes.values()) {
    const isDebit = balance < wallet.balance_centavos;
    // allow_negative alone is not enough: it stays set on a wallet that once went into debt.
    const mayOverdraw = wallet.owner_type === 'platform' ? wallet.allow_negative : overdraft;
    if (isDebit && !mayOverdraw && balance < wallet.held_centavos) {
      throw new AppError('INSUFFICIENT_BALANCE', 'Not enough balance', {
        availableCentavos: Number(wallet.balance_centavos - wallet.held_centavos),
      });
    }
  }
  for (const { wallet, balance } of changes.values()) {
    const needsNegative = !wallet.allow_negative && balance < wallet.held_centavos;
    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        balanceCentavos: balance,
        version: { increment: 1 },
        ...(needsNegative ? { allowNegative: true } : {}),
      },
    });
  }
  await tx.walletTransaction.createMany({ data: rows });
  return { journalId, posted: true };
}
