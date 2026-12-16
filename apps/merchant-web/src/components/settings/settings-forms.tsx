'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantProfile, StoreHours } from '@ebalangay/shared';
import { HoursForm } from '@/components/store/hours-form';
import { LocationForm } from '@/components/store/location-form';
import { StoreDetailsForm } from '@/components/store/store-details-form';
import { useStoreSaved } from '@/lib/use-store-saved';

export function DetailsSettings({
  store,
  typeLocked,
}: {
  store: MerchantProfile;
  typeLocked: boolean;
}) {
  const { t } = useTranslation('merchant');
  const onSaved = useStoreSaved(store.id);
  return (
    <StoreDetailsForm
      store={store}
      phone={store.phone}
      typeLocked={typeLocked}
      submitLabel={t('settings.save')}
      onSaved={onSaved}
    />
  );
}

export function DeliverySettings({ store }: { store: MerchantProfile }) {
  const { t } = useTranslation('merchant');
  const onSaved = useStoreSaved(store.id);
  return <LocationForm store={store} submitLabel={t('settings.save')} onSaved={onSaved} />;
}

export function HoursSettings({ hours, locale }: { hours: StoreHours; locale: Locale }) {
  const { t } = useTranslation('merchant');
  const onSaved = useStoreSaved(hours.merchantId);
  return (
    <HoursForm
      hours={hours}
      locale={locale}
      submitLabel={t('settings.hours.save')}
      onSaved={onSaved}
      onHolidaysChanged={onSaved}
    />
  );
}
