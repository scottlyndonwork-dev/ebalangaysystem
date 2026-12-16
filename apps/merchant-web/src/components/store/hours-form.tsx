'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { StoreHours } from '@ebalangay/shared';
import { useState } from 'react';
import { SaveRow } from '@/components/save-row';
import { DAYS, dayProblem, DEFAULT_SLOT, fromWeek, toWeek } from '@/lib/hours';
import { useSave } from '@/lib/use-save';
import { HolidaysEditor } from './holidays-editor';
import { WeekHoursEditor } from './week-hours-editor';

/** Weekly hours (saved with the button) and special days (saved one by one). */
export function HoursForm({
  hours,
  locale,
  submitLabel,
  onSaved,
  onHolidaysChanged,
}: {
  hours: StoreHours;
  locale: Locale;
  submitLabel: string;
  onSaved: () => void;
  onHolidaysChanged?: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  // Nothing saved yet: suggest the same hours every day.
  const [week, setWeek] = useState(() =>
    hours.weekly.length ? toWeek(hours.weekly) : DAYS.map(() => [DEFAULT_SLOT]),
  );

  const save = () => {
    if (week.every((d) => !d.length)) return saving.fail(t('apply.hours.noneOpen'));
    const problem = week.map(dayProblem).find((p) => p !== null);
    if (problem) return saving.fail(t(`apply.hours.${problem}`));
    void saving.save(
      () => api.merchants.setHours(hours.merchantId, { weekly: fromWeek(week) }),
      onSaved,
    );
  };

  return (
    <div className="flex flex-col">
      <WeekHoursEditor value={week} onChange={setWeek} />
      <div className="mt-4 border-t pt-5">
        <HolidaysEditor
          storeId={hours.merchantId}
          initial={hours.holidays}
          locale={locale}
          onChanged={onHolidaysChanged}
        />
      </div>
      <SaveRow state={saving} label={submitLabel} onClick={save} />
    </div>
  );
}
