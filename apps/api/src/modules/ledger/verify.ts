import type { Db, Tx } from '../../db.js';

export interface LedgerCheck {
  ok: boolean;
  /** Journals whose entries don't sum to zero. */
  unbalancedJournals: string[];
  /** Wallets whose cached balance differs from the sum of their entries. */
  driftedWallets: { walletId: string; cachedCentavos: number; ledgerCentavos: number }[];
}

const MAX_REPORTED = 100;

/** The ledger invariant: every journal nets to zero and every cached balance matches its entries. */
export async function verifyLedger(db: Db | Tx): Promise<LedgerCheck> {
  const journals = await db.$queryRaw<{ journal_id: string }[]>`
    SELECT journal_id FROM wallet_transactions
    GROUP BY journal_id HAVING sum(amount_centavos) <> 0 LIMIT ${MAX_REPORTED}::int`;
  const wallets = await db.$queryRaw<{ id: string; cached: bigint; ledger: bigint }[]>`
    SELECT w.id, w.balance_centavos AS cached, COALESCE(sum(t.amount_centavos), 0)::bigint AS ledger
    FROM wallets w LEFT JOIN wallet_transactions t ON t.wallet_id = w.id
    GROUP BY w.id HAVING w.balance_centavos <> COALESCE(sum(t.amount_centavos), 0)
    LIMIT ${MAX_REPORTED}::int`;
  return {
    ok: !journals.length && !wallets.length,
    unbalancedJournals: journals.map((j) => j.journal_id),
    driftedWallets: wallets.map((w) => ({
      walletId: w.id,
      cachedCentavos: Number(w.cached),
      ledgerCentavos: Number(w.ledger),
    })),
  };
}
