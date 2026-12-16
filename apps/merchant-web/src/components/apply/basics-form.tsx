'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantProfile } from '@ebalangay/shared';
import { StoreDetailsForm } from '@/components/store/store-details-form';
import { applyPath } from '@/lib/apply';
import { useGoTo } from '@/lib/use-go-to';
import { StepIntro } from './step-parts';

/** Without a store, saving starts the application. */
export function BasicsForm({ store, phone }: { store: MerchantProfile | null; phone: string }) {
  const { t } = useTranslation('merchant');
  const goTo = useGoTo();
  return (
    <div>
      <StepIntro title={t('apply.steps.basics')} hint={t('apply.basics.hint')} />
      <StoreDetailsForm
        store={store}
        phone={phone}
        submitLabel={t('apply.saveContinue')}
        onSaved={(saved) => goTo(applyPath(saved.id, 'documents'))}
      />
    </div>
  );
}
