import type { ReactNode } from 'react';
import { TabLinks } from '@/components/tab-links';
import { getT } from '@/lib/locale';
import { PROMOTION_TABS, type PromotionTab, promotionsPath } from '@/lib/promotions';

export async function PromotionsFrame({
  storeId,
  tab,
  children,
}: {
  storeId: string;
  tab: PromotionTab;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.promotions')}</h1>
      <div className="max-w-3xl">
        <TabLinks
          label={t('merchant:promotions.menu')}
          tabs={PROMOTION_TABS.map((s) => ({
            href: promotionsPath(storeId, s),
            label: t(`merchant:promotions.tabs.${s}`),
            current: s === tab,
          }))}
        />
      </div>
      {children}
    </div>
  );
}
