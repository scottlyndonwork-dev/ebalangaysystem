import type { Locale } from '@ebalangay/i18n';
import { DISPLAY_TIME_ZONE, manilaWallTimeToUtc, manilaWeekTime } from '@ebalangay/shared';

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

/** Browsers have no Cebuano dates; Filipino month names are the same words. */
const DATE_LOCALE: Record<Locale, string> = { en: 'en-PH', fil: 'fil-PH', ceb: 'fil-PH' };

/** Date in Manila, e.g. "Dec 16, 2026". Takes a timestamp or a "YYYY-MM-DD" date. */
export function formatDate(value: string, locale: Locale): string {
  const date = value.length === 10 ? manilaWallTimeToUtc(value) : new Date(value);
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(date);
}

/** "HH:mm" as people say it, e.g. "6:00 AM". */
export function formatTime(time: string, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: DISPLAY_TIME_ZONE,
  }).format(manilaWeekTime(0, time));
}

/** Clock time in Manila of a moment, e.g. "2:30 PM". */
export function formatClock(value: string | Date, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: DISPLAY_TIME_ZONE,
  }).format(new Date(value));
}

/** Month and day of a "YYYY-MM-DD" date, e.g. "Dec 16". */
export function formatDay(key: string, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    month: 'short',
    day: 'numeric',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(manilaWallTimeToUtc(key));
}

/** Short weekday name, 0 = Sunday, e.g. "Mon". */
export function formatWeekday(weekday: number, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    weekday: 'short',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(manilaWeekTime(weekday, '12:00'));
}
