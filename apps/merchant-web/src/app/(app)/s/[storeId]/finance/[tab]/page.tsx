import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdSpendPanel } from '@/components/finance/ad-spend';
import { FinanceOverview } from '@/components/finance/finance-overview';
import { PayoutAccounts } from '@/components/finance/payout-accounts';
import { PlanBilling } from '@/components/finance/plan-billing';
import { SettlementsTable } from '@/components/finance/settlements-table';
import { NoAccess } from '@/components/no-access';
import { TabLinks } from '@/components/tab-links';
import {
  FINANCE_ROWS_PER_PAGE,
  FINANCE_TABS,
  type FinanceTab,
  financePath,
  isFinanceTab,
  payoutChangeNeedsCode,
} from '@/lib/finance';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

type Store = NonNullable<Awaited<ReturnType<typeof getStoreFor>>>;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.finance') };
}

export default async function FinancePage({ params }: PageProps<'/s/[storeId]/finance/[tab]'>) {
  const { storeId, tab } = await params;
  if (!isFinanceTab(tab)) notFound();
  const store = await getStoreFor(storeId, 'finance');
  if (!store) return <NoAccess />;
  const t = await getT();
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.finance')}</h1>
      <TabLinks
        label={t('merchant:finance.menu')}
        tabs={FINANCE_TABS.map((s) => ({
          href: financePath(storeId, s),
          label: t(`merchant:finance.tabs.${s}`),
          current: s === tab,
        }))}
      />
      <TabBody tab={tab} store={store} />
    </div>
  );
}

async function TabBody({ tab, store }: { tab: FinanceTab; store: Store }) {
  const locale = await getLocale();
  const { id, status } = store.profile;
  const page = { limit: FINANCE_ROWS_PER_PAGE };
  switch (tab) {
    case 'overview': {
      const [balance, transactions] = await load((api) =>
        Promise.all([api.merchantFinance.balance(id), api.merchantFinance.transactions(id, page)]),
      );
      return (
        <FinanceOverview
          storeId={id}
          locale={locale}
          balance={balance}
          initialTransactions={transactions}
        />
      );
    }
    case 'settlements': {
      const initial = await load((api) => api.merchantFinance.settlements(id, page));
      return <SettlementsTable storeId={id} locale={locale} initial={initial} />;
    }
    case 'payouts': {
      const [accounts, security] = await load((api) =>
        Promise.all([api.merchants.payoutAccounts(id), api.me.security()]),
      );
      return (
        <PayoutAccounts
          storeId={id}
          locale={locale}
          accounts={accounts.items}
          isOwner={store.access.isOwner}
          needsCode={payoutChangeNeedsCode(status)}
          twoStepOn={security.totpEnabled}
        />
      );
    }
    case 'plan': {
      const [billing, invoices] = await load((api) =>
        Promise.all([api.merchantFinance.billing(id), api.merchantFinance.invoices(id, page)]),
      );
      return (
        <PlanBilling storeId={id} locale={locale} billing={billing} initialInvoices={invoices} />
      );
    }
    case 'ads': {
      const initial = await load((api) => api.merchantFinance.adSpend(id));
      return <AdSpendPanel storeId={id} locale={locale} initial={initial} />;
    }
  }
}
