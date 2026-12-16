import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { getT } from '@/lib/locale';
import { STAFF_TABS, staffPath, type StaffTab } from '@/lib/staff';

export async function StaffFrame({
  storeId,
  tab,
  children,
}: {
  storeId: string;
  tab: StaffTab;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.staff')}</h1>
      <TabLinks
        label={t('merchant:staff.menu')}
        tabs={STAFF_TABS.map((s) => ({
          href: staffPath(storeId, s),
          label: t(`merchant:staff.tabs.${s}`),
          current: s === tab,
        }))}
      />
      {children}
    </div>
  );
}
