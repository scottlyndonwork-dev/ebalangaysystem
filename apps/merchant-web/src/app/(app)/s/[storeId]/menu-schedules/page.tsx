import { toManilaParts } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { MenuPreview } from '@/components/menu-schedules/menu-preview';
import { ScheduleEditor } from '@/components/menu-schedules/schedule-editor';
import { NoAccess } from '@/components/no-access';
import { SettingsCard } from '@/components/settings/settings-card';
import { getLocale, getT } from '@/lib/locale';
import { toTime } from '@/lib/menu-schedules';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.menu-schedules') };
}

export default async function MenuSchedulesPage({
  params,
}: PageProps<'/s/[storeId]/menu-schedules'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'menu-schedules'))) return <NoAccess />;
  const [t, locale, schedules, categories] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.menuSchedules.all(storeId)),
    load((api) => api.categories.all(storeId)),
  ]);
  const { dayOfWeek, hour, minute } = toManilaParts(new Date());
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.menu-schedules')}</h1>
      <SettingsCard title={t('merchant:schedules.title')} hint={t('merchant:schedules.hint')}>
        <ScheduleEditor
          storeId={storeId}
          schedules={schedules}
          categories={categories}
          locale={locale}
        />
      </SettingsCard>
      <SettingsCard
        title={t('merchant:schedules.preview.title')}
        hint={t('merchant:schedules.preview.hint')}
      >
        <MenuPreview
          storeId={storeId}
          categories={categories}
          now={{ dayOfWeek, time: toTime(hour * 60 + minute) }}
        />
      </SettingsCard>
    </div>
  );
}
