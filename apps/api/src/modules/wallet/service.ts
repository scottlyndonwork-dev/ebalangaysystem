import type { Wallet, WalletTransaction } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import type { WalletTransaction as WalletTransactionRow } from '../../generated/prisma/client.js';
import { ownerAccount } from '../ledger/accounts.js';
import { loadFinanceSettings } from '../ledger/settings.js';

export const customerWallet = (db: Db | Tx, userId: string) =>
  db.wallet.findUnique({
    where: { ownerType_ownerId_purpose: ownerAccount('customer', userId) },
    select: { id: true, balanceCentavos: true, heldCentavos: true },
  });

/** What the customer can pay with now; 0 while the wallet is switched off. */
export async function spendableWallet(db: Db | Tx, userId: string): Promise<number> {
  if (!(await loadFinanceSettings(db)).customerWalletEnabled) return 0;
  const w = await customerWallet(db, userId);
  return w ? Math.max(0, Number(w.balanceCentavos - w.heldCentavos)) : 0;
}

export async function walletView(db: Db, userId: string): Promise<Wallet> {
  const w = await customerWallet(db, userId);
  return {
    enabled: (await loadFinanceSettings(db)).customerWalletEnabled,
    balanceCentavos: Number(w?.balanceCentavos ?? 0n),
    heldCentavos: Number(w?.heldCentavos ?? 0n),
    currency: 'PHP',
  };
}

export const toWalletTransaction = (t: WalletTransactionRow): WalletTransaction => ({
  id: t.id,
  type: t.type,
  amountCentavos: Number(t.amountCentavos),
  balanceAfterCentavos: Number(t.balanceAfterCentavos),
  orderId: t.orderId,
  description: t.description,
  createdAt: t.createdAt.toISOString(),
});
