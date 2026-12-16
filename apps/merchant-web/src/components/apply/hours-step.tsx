'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { StoreHours } from '@ebalangay/shared';
import { HoursForm } from '@/components/store/hours-form';
import { applyPath } from '@/lib/apply';
import { useGoTo } from '@/lib/use-go-to';
import { StepIntro } from './step-parts';

export function HoursStep({ hours, locale }: { hours: StoreHours; locale: Locale }) {
  const { t } = useTranslation('merchant');
  const goTo = useGoTo();
  return (
    <div>
      <StepIntro title={t('apply.steps.hours')} hint={t('apply.hours.hint')} />
      <HoursForm
        hours={hours}
        locale={locale}
        submitLabel={t('apply.saveContinue')}
        onSaved={() => goTo(applyPath(hours.merchantId, 'payout'))}
      />
    </div>
  );
}
