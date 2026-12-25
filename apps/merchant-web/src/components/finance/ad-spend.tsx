'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type AdSpend, formatCentavos, MAX_ANALYTICS_DAYS } from '@ebalangay/shared';
import { type DateRange, DateRangePicker, Label, StatCard } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Section } from '@/components/analytics/analytics-tables';
import { FormError } from '@/components/code-form';
import {
  ANALYTICS_PRESETS,
  addDays,
  type DayRange,
  dateKeyOf,
  dateOfKey,
  presetRange,
} from '@/lib/analytics';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Money } from './parts';

const k = 'finance.ads';

/** What paid ad taps cost in a chosen range, per campaign. */
export function AdSpendPanel({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  /** The default range, which ends today. */
  initial: AdSpend;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const today = initial.to;
  const [range, setRange] = useState<DayRange>({ from: initial.from, to: initial.to });
  const [picked, setPicked] = useState<DateRange | undefined>({
    from: dateOfKey(initial.from),
    to: dateOfKey(initial.to),
  });
  const isInitial = range.from === initial.from && range.to === initial.to;
  const query = useQuery({
    queryKey: queryKeys.merchants.adSpend(storeId, { ...range }),
    queryFn: ({ signal }) => api.merchantFinance.adSpend(storeId, range, signal),
    initialData: isInitial ? initial : undefined,
    placeholderData: keepPreviousData,
  });
  const data = query.data ?? initial;

  function pickRange(next: DateRange | undefined) {
    setPicked(next);
    if (!next?.from || !next.to) return;
    const to = dateKeyOf(next.to) > today ? today : dateKeyOf(next.to);
    const earliest = addDays(to, -(MAX_ANALYTICS_DAYS - 1));
    const from = dateKeyOf(next.from) < earliest ? earliest : dateKeyOf(next.from);
    setRange({ from, to });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
        <div className="flex flex-col gap-1">
          <Label>{t('analytics.range')}</Label>
          <DateRangePicker
            value={picked}
            onChange={pickRange}
            placeholder={t('analytics.rangePlaceholder')}
            formatDate={(d) => formatDate(dateKeyOf(d), locale)}
            presets={ANALYTICS_PRESETS.map((p) => ({
              label: t(`analytics.presets.${p}`),
              range: () => {
                const r = presetRange(p, today);
                return { from: dateOfKey(r.from), to: dateOfKey(r.to) };
              },
            }))}
          />
        </div>
      </div>
      <FormError>{query.error ? errorText(query.error) : null}</FormError>
      <div className="grid gap-3 sm:grid-cols-3" aria-busy={query.isFetching || undefined}>
        <StatCard label={t(`${k}.total`)} value={formatCentavos(data.totalCentavos)} />
        <StatCard label={t(`${k}.taps`)} value={data.taps} />
        <StatCard
          label={t(`${k}.perTap`)}
          value={data.taps ? formatCentavos(Math.round(data.totalCentavos / data.taps)) : '—'}
        />
      </div>
      <Section
        title={t(`${k}.campaigns`)}
        aside={
          <Link
            href={`/s/${storeId}/promotions/ads`}
            className="text-sm font-medium text-primary hover:underline"
          >
            {t(`${k}.manage`)}
          </Link>
        }
      >
        {data.campaigns.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">{t(`${k}.campaign`)}</th>
                <th className="py-1 text-right font-medium">{t(`${k}.taps`)}</th>
                <th className="py-1 text-right font-medium">{t(`${k}.spent`)}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-2">
                    <Link
                      href={`/s/${storeId}/promotions/ads/${c.id}`}
                      className="font-medium hover:underline"
                    >
                      {c.name}
                    </Link>
                  </td>
                  <td className="py-2 text-right tabular-nums">{c.taps}</td>
                  <td className="py-2 text-right">
                    <Money centavos={c.spentCentavos} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.empty`)}</p>
        )}
      </Section>
    </div>
  );
}
