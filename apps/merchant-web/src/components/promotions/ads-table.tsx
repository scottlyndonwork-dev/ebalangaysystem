'use client';
import { type AdCampaignFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type AdCampaign,
  type AdOptions,
  type CursorPage,
  formatCentavos,
} from '@ebalangay/shared';
import { Button, type ColumnDef, cn, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { AD_FILTERS, type AdFilter, ADS_PER_PAGE, budgetUsed } from '@/lib/ads';
import { adPath } from '@/lib/promotions';
import { AdActions } from './ad-actions';
import { AdStatus, AdStatusNote } from './ad-status';
import { useErrorText } from '@/lib/use-error-text';

/** Balance line for the ads pages; nothing without finance.view. */
export function AdBalance({ options }: { options: AdOptions }) {
  const { t } = useTranslation('merchant');
  if (options.balanceCentavos === null) return null;
  const low = options.balanceCentavos < options.minBidCentavos;
  return (
    <div
      className={cn(
        'rounded-md px-3 py-2 text-sm',
        low ? 'bg-danger-soft text-danger' : 'bg-muted',
      )}
    >
      <span className="font-medium tabular-nums">
        {t('promotions.ads.balance', { amount: formatCentavos(options.balanceCentavos) })}
      </span>
      {low ? <span> · {t('promotions.ads.balanceLow')}</span> : null}
    </div>
  );
}

export function BudgetBar({ ad }: { ad: AdCampaign }) {
  const { t } = useTranslation('merchant');
  const used = budgetUsed(ad);
  return (
    <div className="flex min-w-32 flex-col gap-1">
      <span className="whitespace-nowrap text-xs tabular-nums">
        {t('promotions.ads.spentOf', {
          spent: formatCentavos(ad.stats.spentCentavos),
          budget: formatCentavos(ad.budgetCentavos),
        })}
      </span>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary" style={{ width: `${used}%` }} />
      </div>
    </div>
  );
}

/** The store's ads with their numbers and actions. */
export function AdsTable({
  storeId,
  locale,
  options,
  initial,
}: {
  storeId: string;
  locale: Locale;
  options: AdOptions;
  initial: CursorPage<AdCampaign>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filter, setFilter] = useState<AdFilter>('all');
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const k = 'promotions.ads';

  const query: AdCampaignFilters = {
    limit: ADS_PER_PAGE,
    ...(filter === 'all' ? {} : { status: filter }),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.adCampaigns(storeId, query),
    queryFn: ({ signal }) => api.adCampaigns.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filter === 'all' && !pages.cursor ? { initialData: initial } : {}),
  });
  const changed = useCallback(
    (_: AdCampaign, text: string) => {
      setNotice({ text, error: false });
      void qc.invalidateQueries({ queryKey: queryKeys.merchants.adCampaigns(storeId) });
    },
    [qc, storeId],
  );
  const failed = useCallback((text: string) => setNotice({ text, error: true }), []);

  const columns = useMemo<ColumnDef<AdCampaign, unknown>[]>(
    () => [
      {
        id: 'name',
        header: t(`${k}.name`),
        enableHiding: false,
        cell: ({ row: { original: ad } }) => (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href={adPath(storeId, ad.id)}
                className="font-medium underline-offset-4 hover:underline"
              >
                {ad.name}
              </Link>
              <AdStatus status={ad.status} />
            </div>
            <span className="text-xs text-muted-foreground">
              {t(`${k}.placement.${ad.placement}`)}
            </span>
            <AdStatusNote ad={ad} locale={locale} />
          </div>
        ),
      },
      {
        id: 'budget',
        header: t(`${k}.budget`),
        cell: ({ row }) => <BudgetBar ad={row.original} />,
      },
      {
        id: 'views',
        header: t(`${k}.views`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.impressions}</span>,
      },
      {
        id: 'taps',
        header: t(`${k}.taps`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.taps}</span>,
      },
      {
        id: 'orders',
        header: t(`${k}.orders`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.orders}</span>,
      },
      {
        id: 'costPerOrder',
        header: t(`${k}.costPerOrder`),
        cell: ({ row: { original: ad } }) => (
          <span className="whitespace-nowrap tabular-nums">
            {ad.stats.costPerOrderCentavos === null
              ? '—'
              : formatCentavos(ad.stats.costPerOrderCentavos)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t(`${k}.actions`),
        enableHiding: false,
        cell: ({ row: { original: ad } }) => (
          <AdActions
            storeId={storeId}
            ad={ad}
            balanceCentavos={options.balanceCentavos}
            onChanged={changed}
            onError={failed}
          />
        ),
      },
    ],
    [t, locale, storeId, options.balanceCentavos, changed, failed],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
        <Button asChild>
          <Link href={adPath(storeId, 'new')}>
            <Plus /> {t(`${k}.add`)}
          </Link>
        </Button>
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
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(ad) => ad.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t(`${k}.filter`),
            allLabel: t(`${k}.filters.all`),
            options: AD_FILTERS.filter((f) => f !== 'all').map((value) => ({
              value,
              label: t(`${k}.filters.${value}`),
            })),
            value: filter === 'all' ? null : filter,
            onChange: (v) => {
              setFilter(AD_FILTERS.find((f) => f === v) ?? 'all');
              pages.reset();
            },
          },
        ]}
        labels={{
          search: '',
          columns: t('promotions.discounts.columns'),
          exportCsv: '',
          previous: t('promotions.discounts.previous'),
          next: t('promotions.discounts.next'),
          noResults: t(filter === 'all' ? `${k}.empty` : `${k}.noMatch`),
          sortBy: (column) => t('promotions.discounts.sortBy', { column }),
        }}
      />
    </div>
  );
}
