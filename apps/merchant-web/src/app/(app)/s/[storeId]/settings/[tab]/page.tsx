import { isStoreLocationSet } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { KeyItems } from '@/components/settings/key-items';
import { OrderRules } from '@/components/settings/order-rules';
import { Performance } from '@/components/settings/performance';
import { SettingsCard } from '@/components/settings/settings-card';
import {
  DeliverySettings,
  DetailsSettings,
  HoursSettings,
} from '@/components/settings/settings-forms';
import { StoreImages } from '@/components/settings/store-images';
import { StoreTags } from '@/components/settings/store-tags';
import { canEditApplication } from '@/lib/apply';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { isSettingsTab, SETTINGS_TABS, settingsPath, type SettingsTab } from '@/lib/settings';
import { getStoreFor } from '@/lib/store';

type Store = NonNullable<Awaited<ReturnType<typeof getStoreFor>>>;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.settings') };
}

export default async function SettingsPage({ params }: PageProps<'/s/[storeId]/settings/[tab]'>) {
  const { storeId, tab } = await params;
  if (!isSettingsTab(tab)) notFound();
  const store = await getStoreFor(storeId, 'settings');
  if (!store) return <NoAccess />;
  const t = await getT();
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.settings')}</h1>
      <nav aria-label={t('merchant:settings.menu')}>
        <ul className="flex gap-1 overflow-x-auto rounded-md bg-muted p-1">
          {SETTINGS_TABS.map((s) => (
            <li key={s} className="flex-1">
              <Link
                href={settingsPath(storeId, s)}
                aria-current={s === tab ? 'page' : undefined}
                className={cn(
                  'flex h-9 items-center justify-center whitespace-nowrap rounded-sm px-3 text-sm font-medium',
                  s === tab ? 'bg-background shadow-sm' : 'text-muted-foreground',
                )}
              >
                {t(`merchant:settings.tabs.${s}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <TabBody tab={tab} store={store} />
    </div>
  );
}

async function TabBody({ tab, store }: { tab: SettingsTab; store: Store }) {
  const t = await getT();
  const { profile, access } = store;
  const { id } = profile;
  switch (tab) {
    case 'profile': {
      const tags = await load((api) => api.stores.tags());
      return (
        <>
          <SettingsCard
            title={t('merchant:settings.images.title')}
            hint={t('merchant:settings.images.hint')}
          >
            <StoreImages store={profile} />
          </SettingsCard>
          <SettingsCard
            title={t('merchant:settings.profile.title')}
            hint={t('merchant:apply.basics.hint')}
          >
            <DetailsSettings store={profile} typeLocked={!canEditApplication(profile.status)} />
          </SettingsCard>
          <SettingsCard
            title={t('merchant:settings.tags.title')}
            hint={t('merchant:settings.tags.hint')}
          >
            <StoreTags store={profile} choices={tags.items} />
          </SettingsCard>
        </>
      );
    }
    case 'hours': {
      const [hours, locale] = await Promise.all([
        load((api) => api.merchants.hours(id)),
        getLocale(),
      ]);
      return (
        <SettingsCard
          title={t('merchant:settings.hours.title')}
          hint={t('merchant:apply.hours.hint')}
        >
          <HoursSettings hours={hours} locale={locale} />
        </SettingsCard>
      );
    }
    case 'delivery':
      return (
        <SettingsCard
          title={t('merchant:settings.delivery.title')}
          hint={t('merchant:apply.location.hint')}
        >
          {isStoreLocationSet(profile.location) && !profile.zoneId ? (
            <p className="mb-4 rounded-md bg-accent-soft px-3 py-2 text-sm">
              {t('merchant:settings.delivery.outsideZone')}
            </p>
          ) : null}
          <DeliverySettings store={profile} />
        </SettingsCard>
      );
    case 'ordering': {
      const [keyItems, protection] = await load((api) =>
        Promise.all([
          api.products.list(id, { key: true, limit: 100 }),
          api.merchants.protection(id),
        ]),
      );
      return (
        <>
          <SettingsCard
            title={t('merchant:settings.rules.title')}
            hint={t('merchant:settings.rules.pauseHint')}
          >
            <OrderRules store={profile} />
          </SettingsCard>
          <SettingsCard
            title={t('merchant:settings.autoPause.title')}
            hint={t('merchant:settings.autoPause.hint')}
          >
            <KeyItems
              storeId={id}
              initial={keyItems.items}
              canEdit={access.permissions.includes('catalog.edit')}
            />
          </SettingsCard>
          <SettingsCard
            title={t('merchant:settings.protection.title')}
            hint={t('merchant:settings.protection.body', { percent: protection.rateBps / 100 })}
          />
        </>
      );
    }
    case 'performance':
      return <Performance store={profile} badge={await load((api) => api.merchants.badge(id))} />;
  }
}
