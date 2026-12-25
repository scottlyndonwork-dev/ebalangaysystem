import { TabLinks } from '@/components/tab-links';
import { getT } from '@/lib/locale';
import { supportPath } from '@/lib/support';

/** Title and the tickets / help center tabs. */
export async function SupportHeader({
  storeId,
  current,
}: {
  storeId: string;
  current: 'tickets' | 'help' | null;
}) {
  const t = await getT();
  return (
    <>
      <h1 className="text-xl font-semibold">{t('merchant:nav.support')}</h1>
      <TabLinks
        label={t('merchant:support.menu')}
        tabs={[
          {
            href: supportPath(storeId),
            label: t('merchant:support.tabs.tickets'),
            current: current === 'tickets',
          },
          {
            href: supportPath(storeId, 'help'),
            label: t('merchant:support.tabs.help'),
            current: current === 'help',
          },
        ]}
      />
    </>
  );
}
