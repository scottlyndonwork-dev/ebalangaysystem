import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { getT } from '@/lib/locale';
import { wholesalePath, type WholesaleTab } from '@/lib/wholesale';

export async function WholesaleFrame({
  storeId,
  tabs,
  tab,
  children,
}: {
  storeId: string;
  /** Those this person may open. */
  tabs: readonly WholesaleTab[];
  tab: WholesaleTab;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.wholesale')}</h1>
      <div className="max-w-md">
        <TabLinks
          label={t('merchant:wholesale.menu')}
          tabs={tabs.map((s) => ({
            href: wholesalePath(storeId, s),
            label: t(`merchant:wholesale.tabs.${s}`),
            current: s === tab,
          }))}
        />
      </div>
      {children}
    </div>
  );
}
