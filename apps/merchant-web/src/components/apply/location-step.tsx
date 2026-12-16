'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantProfile } from '@ebalangay/shared';
import { LocationForm } from '@/components/store/location-form';
import { applyPath } from '@/lib/apply';
import { useGoTo } from '@/lib/use-go-to';
import { StepIntro } from './step-parts';

export function LocationStep({ store }: { store: MerchantProfile }) {
  const { t } = useTranslation('merchant');
  const goTo = useGoTo();
  return (
    <div>
      <StepIntro title={t('apply.steps.location')} hint={t('apply.location.hint')} />
      <LocationForm
        store={store}
        submitLabel={t('apply.saveContinue')}
        onSaved={() => goTo(applyPath(store.id, 'hours'))}
      />
    </div>
  );
}
