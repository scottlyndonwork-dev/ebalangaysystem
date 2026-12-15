import { randomUUID } from 'node:crypto';
import { Rooms, SocketEvent } from '@ebalangay/shared';
import * as Sentry from '@sentry/node';
import type { Logger } from 'pino';
import type { Db, Tx } from '../../db.js';
import { writeEvent } from '../../lib/outbox.js';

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

/** Nightly: tells ops when the invariant is broken. It never corrects anything by itself. */
export async function checkLedger(deps: { db: Db; log?: Logger }): Promise<LedgerCheck> {
  const check = await verifyLedger(deps.db);
  if (check.ok) return check;
  deps.log?.error({ check }, 'ledger does not add up');
  // Ops may not be looking at the admin app at night; Sentry notifies them.
  Sentry.captureMessage('Ledger does not add up', { level: 'fatal', extra: { check } });
  await deps.db.$transaction((tx) =>
    writeEvent(tx, {
      event: SocketEvent.ADMIN_LEDGER_ALERT,
      aggregateType: 'ledger_check',
      aggregateId: randomUUID(),
      version: 1,
      data: {
        unbalancedJournals: check.unbalancedJournals.length,
        driftedWallets: check.driftedWallets.length,
      },
      rooms: [Rooms.admin()],
    }),
  );
  return check;
}
