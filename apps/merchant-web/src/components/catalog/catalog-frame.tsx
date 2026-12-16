import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { CATALOG_TABS, catalogPath, type CatalogTab } from '@/lib/catalog';
import { getT } from '@/lib/locale';

export async function CatalogFrame({
  storeId,
  tab,
  children,
}: {
  storeId: string;
  tab: CatalogTab;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.catalog')}</h1>
      <div className="max-w-md">
        <TabLinks
          label={t('merchant:catalog.menu')}
          tabs={CATALOG_TABS.map((s) => ({
            href: catalogPath(storeId, s),
            label: t(`merchant:catalog.tabs.${s}`),
            current: s === tab,
          }))}
        />
      </div>
      {children}
    </div>
  );
}
