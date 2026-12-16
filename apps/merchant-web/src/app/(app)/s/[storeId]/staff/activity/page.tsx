import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { SettingsCard } from '@/components/settings/settings-card';
import { ActivityLog } from '@/components/staff/activity-log';
import { StaffFrame } from '@/components/staff/staff-frame';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:staff.activityTitle') };
}

export default async function StaffActivityPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/staff/activity'>) {
  const [{ storeId }, query] = await Promise.all([params, searchParams]);
  if (!(await getStoreFor(storeId, 'staff'))) return <NoAccess />;
  const [t, locale, staff] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.merchants.staff(storeId)),
  ]);
  const person = staff.items.find((s) => s.id === query.person)?.id ?? null;
  const firstPage = await load((api) =>
    api.merchants.activity(storeId, person ? { staffId: person } : {}),
  );
  return (
    <StaffFrame storeId={storeId} tab="activity">
      <SettingsCard
        title={t('merchant:staff.activityTitle')}
        hint={t('merchant:staff.activityHint')}
      >
        <ActivityLog
          key={person}
          storeId={storeId}
          staff={staff.items.map(({ id, displayName }) => ({ id, displayName }))}
          person={person}
          firstPage={firstPage}
          locale={locale}
        />
      </SettingsCard>
    </StaffFrame>
  );
}
