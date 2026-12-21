'use client';
import { type OrderFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  formatCentavos,
  hasDeliveryReceipt,
  type MerchantOrder,
} from '@ebalangay/shared';
import {
  Button,
  type ColumnDef,
  DataTable,
  downloadBlob,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useTableLabels } from '@/components/inventory/use-table-labels';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import {
  ORDER_GROUP_NAMES,
  ORDER_GROUPS,
  type OrderGroup,
  WHOLESALE_ROWS_PER_PAGE,
} from '@/lib/wholesale';

export function WholesaleOrders({
  storeId,
  initial,
  locale,
}: {
  storeId: string;
  /** First page of every status. */
  initial: CursorPage<MerchantOrder>;
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const query: OrderFilters = {
    type: 'wholesale',
    limit: WHOLESALE_ROWS_PER_PAGE,
    ...(group ? { status: [...ORDER_GROUPS[group]] } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.orders.list({ merchantId: storeId, ...query }),
    queryFn: ({ signal }) => api.merchantOrders.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(group || pages.cursor ? {} : { initialData: initial }),
  });

  const columns = useMemo<ColumnDef<MerchantOrder, unknown>[]>(
    () => [
      {
        id: 'order',
        header: t('wholesale.orders.order'),
        cell: ({ row: { original: o } }) => (
          <div className="flex flex-col items-start gap-1">
            <span className="whitespace-nowrap font-medium">{o.code}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
              {t('wholesale.orders.tag')}
            </span>
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'placed',
        header: t('wholesale.orders.placed'),
        cell: ({ row: { original: o } }) => {
          const at = o.placedAt ?? o.createdAt;
          return (
            <time dateTime={at} className="whitespace-nowrap">
              {formatDateTime(at, locale)}
            </time>
          );
        },
      },
      {
        id: 'buyer',
        header: t('wholesale.orders.buyer'),
        cell: ({ row: { original: o } }) => (
          <span className="break-words">
            {o.customerName ?? o.deliveryAddress?.recipientName ?? ''}
          </span>
        ),
      },
      {
        id: 'items',
        header: t('wholesale.orders.items'),
        cell: ({ row }) => (
          <ul className="min-w-40">
            {row.original.items
              .filter((i) => i.removedAt === null)
              .map((i) => (
                <li key={i.id} className="break-words">
                  {i.quantity} × {i.variantName ? `${i.name} (${i.variantName})` : i.name}
                </li>
              ))}
          </ul>
        ),
      },
      {
        id: 'total',
        header: t('wholesale.orders.total'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.pricing.totalCentavos)}
          </span>
        ),
        enableHiding: false,
      },
      {
        id: 'status',
        header: t('wholesale.orders.status'),
        cell: ({ row }) => t(`orders:status.${row.original.status}`),
        enableHiding: false,
      },
      {
        id: 'receipt',
        header: t('wholesale.orders.receipt'),
        cell: ({ row }) => <ReceiptCell storeId={storeId} order={row.original} />,
        enableHiding: false,
      },
    ],
    [t, locale, storeId],
  );
  const labels = useTableLabels(t(group ? 'wholesale.orders.noMatch' : 'wholesale.orders.empty'));

  return (
    <div className="flex flex-col gap-3">
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t('wholesale.tabs.orders')}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(o) => o.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t('wholesale.orders.status'),
            allLabel: t('wholesale.orders.anyStatus'),
            options: ORDER_GROUP_NAMES.map((value) => ({
              value,
              label: t(`wholesale.orders.groups.${value}`),
            })),
            value: group,
            onChange: (v) => {
              setGroup(ORDER_GROUP_NAMES.find((g) => g === v) ?? null);
              pages.reset();
            },
          },
        ]}
        labels={labels}
      />
    </div>
  );
}

function ReceiptCell({ storeId, order: o }: { storeId: string; order: MerchantOrder }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const download = useMutation({
    mutationFn: () => api.merchantOrders.deliveryReceipt(storeId, o.id),
    onSuccess: (pdf) => downloadBlob(`delivery-receipt-${o.code}.pdf`, pdf),
  });
  if (!hasDeliveryReceipt(o)) {
    return o.status === 'placed' ? (
      <span className="text-xs text-muted-foreground">{t('wholesale.orders.receiptLater')}</span>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={download.isPending}
        aria-label={t('wholesale.orders.downloadNamed', { code: o.code })}
        onClick={() => download.mutate()}
      >
        {t('wholesale.orders.download')}
      </Button>
      {download.isError ? <FormError>{errorText(download.error)}</FormError> : null}
    </div>
  );
}
