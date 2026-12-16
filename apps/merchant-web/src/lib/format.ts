import type { Locale } from '@ebalangay/i18n';
import { DISPLAY_TIME_ZONE } from '@ebalangay/shared';

/** Short date and time in Manila, e.g. "Dec 16, 2:30 PM". */
export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(`${locale}-PH`, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(new Date(iso));
}
