import type { CodRemittance, CodRemittanceMethod, CodRemittanceStatus } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type { CodRemittance as CodRemittanceRow } from '../../generated/prisma/client.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../ledger/accounts.js';
import { postJournal } from '../ledger/journal.js';

/** Sum of the rider's remittances still waiting for review. */
export async function pendingRemittanceCentavos(db: Db | Tx, riderId: string): Promise<bigint> {
  const agg = await db.codRemittance.aggregate({
    where: { riderId, status: 'pending' },
    _sum: { amountCentavos: true },
  });
  return agg._sum.amountCentavos ?? 0n;
}

export function toCodRemittance(r: CodRemittanceRow): CodRemittance {
  return {
    id: r.id,
    riderId: r.riderId,
    amountCentavos: Number(r.amountCentavos),
    method: r.method as CodRemittanceMethod,
    status: r.status as CodRemittanceStatus,
    providerRef: r.providerRef,
    createdAt: r.createdAt.toISOString(),
    confirmedAt: r.confirmedAt?.toISOString() ?? null,
  };
}

/**
 * Confirmed remittance: lowers the rider's balance and links unremitted collections to it,
 * oldest first, while they fit in the amount (a partly covered collection stays open).
 */
export async function applyRemittance(
  tx: Tx,
  r: { id: string; riderId: string; amountCentavos: bigint },
): Promise<number> {
  const open = await tx.codCollection.findMany({
    where: { riderId: r.riderId, remittanceId: null },
    orderBy: [{ collectedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, amountCentavos: true },
  });
  let left = r.amountCentavos;
  const ids: string[] = [];
  for (const c of open) {
    if (c.amountCentavos > left) break;
    left -= c.amountCentavos;
    ids.push(c.id);
  }
  if (ids.length) {
    await tx.codCollection.updateMany({
      where: { id: { in: ids }, remittanceId: null },
      data: { remittanceId: r.id },
    });
  }
  // Never below zero: a balance edited by ops meanwhile must not go negative.
  await tx.$executeRaw`
    UPDATE riders
       SET cod_balance_centavos = GREATEST(cod_balance_centavos - ${r.amountCentavos}, 0),
           version = version + 1, updated_at = now()
     WHERE id = ${r.riderId}::uuid`;
  return ids.length;
}

/**
 * Ledger side of a confirmed remittance: the rider owes less COD cash, paid by money received or
 * (`wallet_offset`) by their own earnings. Throws INSUFFICIENT_BALANCE when earnings don't cover it.
 */
export async function postRemittance(
  tx: Tx,
  r: { id: string; riderId: string; amountCentavos: bigint; method: string },
): Promise<void> {
  const amount = Number(r.amountCentavos);
  const offset = r.method === 'wallet_offset';
  const description = offset ? 'COD cash paid from earnings' : 'COD cash handed in';
  await postJournal(tx, {
    key: `cod-remittance:${r.id}`,
    entries: [
      {
        account: platformAccount(PlatformAccount.COD_RECEIVABLE),
        amountCentavos: amount,
        type: 'cod',
        description,
      },
      {
        account: offset
          ? ownerAccount('rider', r.riderId)
          : platformAccount(PlatformAccount.CASH_CLEARING),
        amountCentavos: -amount,
        type: 'cod',
        description,
      },
    ],
  });
}
