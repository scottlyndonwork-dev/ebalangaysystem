'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type HolidayClosure, manilaDateKey } from '@ebalangay/shared';
import { Button, Input, Label, Switch } from '@ebalangay/ui-web';
import { X } from 'lucide-react';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { formatDate } from '@/lib/format';
import { dayProblem, DEFAULT_SLOT } from '@/lib/hours';
import { useErrorText } from '@/lib/use-error-text';
import { TimeRange } from './week-hours-editor';

/** Closed days and special hours; each change is saved right away. */
export function HolidaysEditor({
  storeId,
  initial,
  locale,
  onChanged,
}: {
  storeId: string;
  initial: readonly HolidayClosure[];
  locale: Locale;
  onChanged?: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [items, setItems] = useState(initial);
  const [date, setDate] = useState('');
  const [closed, setClosed] = useState(true);
  const [hours, setHours] = useState(DEFAULT_SLOT);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<{ holidays: HolidayClosure[] }>) => {
    setBusy(true);
    setError(null);
    try {
      setItems((await fn()).holidays);
      onChanged?.();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (!date || date < manilaDateKey(new Date())) return setError(t('apply.hours.dateRequired'));
    if (!closed && dayProblem([hours])) return setError(t('apply.hours.missing'));
    const saved = await run(() =>
      api.merchants.setHoliday(storeId, date, {
        closed,
        opensAt: closed ? null : hours.opensAt,
        closesAt: closed ? null : hours.closesAt,
        note: note.trim() || null,
      }),
    );
    if (saved) {
      setDate('');
      setNote('');
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="font-semibold">{t('apply.hours.holidays')}</h3>
        <p className="text-sm text-muted-foreground">{t('apply.hours.holidaysHint')}</p>
      </div>
      {items.length ? (
        <ul className="flex flex-col gap-2">
          {items.map((h) => {
            const day = formatDate(h.date, locale);
            return (
              <li
                key={h.date}
                className="flex items-center gap-3 rounded-md border px-3 py-1.5 text-sm"
              >
                <span className="font-medium">{day}</span>
                <span className="text-muted-foreground">
                  {h.closed ? t('apply.hours.closedAllDay') : `${h.opensAt} – ${h.closesAt}`}
                  {h.note ? ` · ${h.note}` : ''}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto"
                  disabled={busy}
                  aria-label={t('apply.hours.remove', { date: day })}
                  onClick={() => void run(() => api.merchants.removeHoliday(storeId, h.date))}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('apply.hours.noHolidays')}</p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="holiday-date">{t('apply.hours.date')}</Label>
          <Input
            id="holiday-date"
            type="date"
            min={manilaDateKey(new Date())}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-44"
          />
        </div>
        <div className="flex min-w-44 flex-1 flex-col gap-1.5">
          <Label htmlFor="holiday-note">{t('apply.hours.note')}</Label>
          <Input
            id="holiday-note"
            value={note}
            maxLength={120}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="flex h-10 items-center gap-2">
          <Switch id="holiday-closed" checked={closed} onCheckedChange={setClosed} />
          <Label htmlFor="holiday-closed">{t('apply.hours.closedAllDay')}</Label>
        </div>
        {closed ? null : (
          <TimeRange label={t('apply.hours.holidays')} value={hours} onChange={setHours} />
        )}
        <Button variant="outline" disabled={busy} onClick={() => void add()}>
          {t('apply.hours.add')}
        </Button>
      </div>
      <FormError>{error}</FormError>
    </section>
  );
}
