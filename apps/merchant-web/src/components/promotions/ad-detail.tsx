'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type AdCampaign, type AdOptions, formatCentavos } from '@ebalangay/shared';
import { Card, LineChart, StatCard } from '@ebalangay/ui-web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { tapRate } from '@/lib/ads';
import { formatDate, formatDateTime } from '@/lib/format';
import { promotionsPath } from '@/lib/promotions';
import { useErrorText } from '@/lib/use-error-text';
import { AdActions } from './ad-actions';
import { AdStatus, AdStatusNote } from './ad-status';
import { AdBalance, BudgetBar } from './ads-table';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** One ad: what it is, its actions, and how it does day by day. */
export function AdDetail({
  storeId,
  locale,
  options,
  initial,
  saved,
}: {
  storeId: string;
  locale: Locale;
  options: AdOptions;
  initial: AdCampaign;
  /** Set when the editor just saved it. */
  saved: 'created' | 'updated' | null;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const k = 'promotions.ads';
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    saved ? { text: t(`${k}.${saved}`), error: false } : null,
  );
  const key = [...queryKeys.merchants.adCampaigns(storeId), initial.id] as const;
  const ad =
    useQuery({
      queryKey: key,
      queryFn: ({ signal }) => api.adCampaigns.get(storeId, initial.id, signal),
      initialData: initial,
    }).data ?? initial;
  const perf = useQuery({
    queryKey: [...key, 'performance'],
    queryFn: ({ signal }) => api.adCampaigns.performance(storeId, initial.id, signal),
  });

  const zones = options.zones.filter((z) => ad.zoneIds.includes(z.id));
  const stats = perf.data?.totals ?? ad.stats;
  const rate = tapRate(stats);
  const days = perf.data?.days ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={promotionsPath(storeId, 'ads')}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {t(`${k}.back`)}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{ad.name}</h2>
            <AdStatus status={ad.status} />
          </div>
          <AdStatusNote ad={ad} locale={locale} />
        </div>
        <AdActions
          storeId={storeId}
          ad={ad}
          size="default"
          balanceCentavos={options.balanceCentavos}
          onChanged={(next, text) => {
            setNotice({ text, error: false });
            qc.setQueryData(key, next);
            void qc.invalidateQueries({ queryKey: queryKeys.merchants.adCampaigns(storeId) });
          }}
          onError={(text) => setNotice({ text, error: true })}
        />
      </div>
      <AdBalance options={options} />
      {notice ? (
        notice.error ? (
          <FormError>{notice.text}</FormError>
        ) : (
          <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
            {notice.text}
          </p>
        )
      ) : null}

      <Card className="grid gap-4 p-4 sm:grid-cols-[1fr_auto]">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label={t(`${k}.detail.schedule`)}>
            {t(`${k}.detail.window`, {
              start: formatDateTime(ad.startsAt, locale),
              end: formatDateTime(ad.endsAt, locale),
            })}
          </Fact>
          <Fact label={t(`${k}.detail.placement`)}>{t(`${k}.placement.${ad.placement}`)}</Fact>
          <Fact label={t(`${k}.detail.areas`)}>
            {zones.length
              ? zones.map((z) => `${z.name}, ${z.city}`).join(' · ')
              : t(`${k}.detail.ownArea`)}
          </Fact>
          <Fact label={t(`${k}.detail.barangays`)}>
            {ad.barangays.length ? ad.barangays.join(', ') : t(`${k}.detail.everyBarangay`)}
          </Fact>
          <Fact label={t(`${k}.detail.headline`)}>
            {ad.headline ?? t(`${k}.detail.noHeadline`)}
          </Fact>
          <Fact label={t(`${k}.detail.bid`)}>{formatCentavos(ad.bidCentavos)}</Fact>
          <Fact label={t(`${k}.detail.budget`)}>
            <BudgetBar ad={{ ...ad, stats }} />
          </Fact>
        </dl>
        <figure className="flex flex-col gap-1">
          {ad.creativeUrl ? (
            <img
              src={ad.creativeUrl}
              alt={t(`${k}.form.pictureAlt`)}
              className="h-32 w-56 rounded-md border object-cover"
            />
          ) : null}
          <figcaption className="text-xs text-muted-foreground">
            {t(`${k}.detail.picture`)}
            {ad.creativeUrl ? null : `: ${t(`${k}.detail.coverPhoto`)}`}
          </figcaption>
        </figure>
      </Card>

      <section aria-labelledby="ad-performance" className="flex flex-col gap-3">
        <h2 id="ad-performance" className="text-base font-semibold">
          {t(`${k}.perf.heading`)}
        </h2>
        <FormError>{perf.error ? errorText(perf.error) : null}</FormError>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label={t(`${k}.views`)} value={stats.impressions} />
          <StatCard
            label={t(`${k}.taps`)}
            value={
              <span className="flex flex-col">
                <span>{stats.taps}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`${k}.perf.paidTaps`, { count: stats.paidTaps })}
                  {rate === null ? null : ` · ${t(`${k}.perf.tapRate`, { rate })}`}
                </span>
              </span>
            }
          />
          <StatCard
            label={t(`${k}.orders`)}
            value={
              <span className="flex flex-col">
                <span>{stats.orders}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`${k}.perf.ordersHint`)}
                </span>
              </span>
            }
          />
          <StatCard label={t(`${k}.perf.spent`)} value={formatCentavos(stats.spentCentavos)} />
          <StatCard
            label={t(`${k}.costPerOrder`)}
            value={
              stats.costPerOrderCentavos === null
                ? t(`${k}.perf.noOrders`)
                : formatCentavos(stats.costPerOrderCentavos)
            }
          />
        </div>
        {perf.isPending ? null : days.length ? (
          <Card className="p-4">
            <LineChart
              data={days}
              xKey="date"
              series={[
                { key: 'impressions', label: t(`${k}.views`) },
                { key: 'taps', label: t(`${k}.taps`) },
                { key: 'orders', label: t(`${k}.orders`) },
              ]}
              xFormatter={(d) => formatDate(d, locale)}
              ariaLabel={t(`${k}.perf.chart`)}
            />
            <table className="sr-only">
              <caption>{t(`${k}.perf.chart`)}</caption>
              <thead>
                <tr>
                  <th scope="col">{t(`${k}.perf.date`)}</th>
                  <th scope="col">{t(`${k}.views`)}</th>
                  <th scope="col">{t(`${k}.taps`)}</th>
                  <th scope="col">{t(`${k}.orders`)}</th>
                  <th scope="col">{t(`${k}.perf.spent`)}</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date}>
                    <th scope="row">{formatDate(d.date, locale)}</th>
                    <td>{d.impressions}</td>
                    <td>{d.taps}</td>
                    <td>{d.orders}</td>
                    <td>{formatCentavos(d.spentCentavos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.perf.noData`)}</p>
        )}
      </section>
    </div>
  );
}
