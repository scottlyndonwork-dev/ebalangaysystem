import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { INVENTORY_TABS, inventoryPath, type InventoryTab } from '@/lib/inventory';
import { getT } from '@/lib/locale';

export async function InventoryFrame({
  storeId,
  tab,
  children,
}: {
  storeId: string;
  tab: InventoryTab;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.inventory')}</h1>
      <div className="max-w-md">
        <TabLinks
          label={t('merchant:inventory.menu')}
          tabs={INVENTORY_TABS.map((s) => ({
            href: inventoryPath(storeId, s),
            label: t(`merchant:inventory.tabs.${s}`),
            current: s === tab,
          }))}
        />
      </div>
      {children}
    </div>
  );
}
