import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { getT } from '@/lib/locale';
import { ORDER_TABS, type OrderTab, ordersPath } from '@/lib/orders';

export async function OrdersFrame({
  storeId,
  tab,
  actions,
  children,
}: {
  storeId: string;
  tab: OrderTab;
  /** Shown next to the title. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t('merchant:nav.orders')}</h1>
        {actions}
      </div>
      <div className="max-w-md">
        <TabLinks
          label={t('merchant:orders.menu')}
          tabs={ORDER_TABS.map((s) => ({
            href: ordersPath(storeId, s),
            label: t(`merchant:orders.tabs.${s}`),
            current: s === tab,
          }))}
        />
      </div>
      {children}
    </div>
  );
}
