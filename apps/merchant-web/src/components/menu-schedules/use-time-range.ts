'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { useCallback } from 'react';
import { formatTime } from '@/lib/format';
import type { MenuWindow } from '@/lib/menu-schedules';

/** "6:00 AM – 10:00 AM", and that it ends on the next day when it does. */
export function useTimeRange(locale: Locale) {
  const { t } = useTranslation('merchant');
  return useCallback(
    ({ startTime, endTime }: Pick<MenuWindow, 'startTime' | 'endTime'>) =>
      t(endTime <= startTime ? 'schedules.rangeOvernight' : 'schedules.range', {
        from: formatTime(startTime, locale),
        to: formatTime(endTime, locale),
      }),
    [t, locale],
  );
}
