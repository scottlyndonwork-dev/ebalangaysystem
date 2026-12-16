import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { SettingsCard } from '@/components/settings/settings-card';
import { StaffFrame } from '@/components/staff/staff-frame';
import { Team } from '@/components/staff/team';
import { getT } from '@/lib/locale';
import { getMe, load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.staff') };
}

export default async function StaffPage({ params }: PageProps<'/s/[storeId]/staff'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'staff');
  if (!store) return <NoAccess />;
  const [t, me, staff] = await Promise.all([
    getT(),
    getMe(),
    load((api) => api.merchants.staff(storeId)),
  ]);
  const { isOwner, permissions } = store.access;
  return (
    <StaffFrame storeId={storeId} tab="team">
      <SettingsCard title={t('merchant:staff.title')} hint={t('merchant:staff.hint')}>
        <Team
          storeId={storeId}
          staff={staff.items}
          viewer={{ userId: me.id, isOwner, permissions }}
        />
      </SettingsCard>
    </StaffFrame>
  );
}
