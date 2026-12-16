'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { StoreHours } from '@ebalangay/shared';
import { Button } from '@ebalangay/ui-web';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { HolidaysEditor } from '@/components/store/holidays-editor';
import { WeekHoursEditor } from '@/components/store/week-hours-editor';
import { applyPath } from '@/lib/apply';
import { DAYS, dayProblem, DEFAULT_SLOT, fromWeek, toWeek } from '@/lib/hours';
import { useErrorText } from '@/lib/use-error-text';
import { useGoTo } from '@/lib/use-go-to';
import { StepIntro } from './step-parts';

export function HoursStep({
  storeId,
  hours,
  locale,
}: {
  storeId: string;
  hours: StoreHours;
  locale: Locale;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const goTo = useGoTo();
  const errorText = useErrorText();
  // Nothing saved yet: suggest the same hours every day.
  const [week, setWeek] = useState(() =>
    hours.weekly.length ? toWeek(hours.weekly) : DAYS.map(() => [DEFAULT_SLOT]),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setError(null);
    if (week.every((d) => !d.length)) return setError(t('apply.hours.noneOpen'));
    const problem = week.map(dayProblem).find((p) => p !== null);
    if (problem) return setError(t(`apply.hours.${problem}`));
    setSaving(true);
    try {
      await api.merchants.setHours(storeId, { weekly: fromWeek(week) });
      goTo(applyPath(storeId, 'payout'));
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col">
      <StepIntro title={t('apply.steps.hours')} hint={t('apply.hours.hint')} />
      <WeekHoursEditor value={week} onChange={setWeek} />
      <div className="mt-4 border-t pt-5">
        <HolidaysEditor storeId={storeId} initial={hours.holidays} locale={locale} />
      </div>
      <div className="mt-6 flex flex-col gap-4">
        <FormError>{error}</FormError>
        <Button className="self-start" disabled={saving} onClick={() => void save()}>
          {t('apply.saveContinue')}
        </Button>
      </div>
    </div>
  );
}
