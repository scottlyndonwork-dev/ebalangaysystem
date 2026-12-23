'use client';
import { type OrderFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  formatCentavos,
  type LatLng,
  type MerchantOrder,
  OrderType,
  PaymentMethod,
} from '@ebalangay/shared';
import {
  type ColumnDef,
  DataTable,
  type DataTableFilter,
  downloadBlob,
  Input,
  Label,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { formatDateTime } from '@/lib/format';
import {
  HISTORY_ROWS_PER_PAGE,
  historyRange,
  ORDER_GROUP_NAMES,
  ORDER_GROUPS,
  type OrderGroup,
} from '@/lib/orders';
import { useErrorText } from '@/lib/use-error-text';
import { OrderBadges } from './order-card';
import { OrderPanel } from './order-panel';

const TYPES = Object.values(OrderType);
const PAYMENTS = Object.values(PaymentMethod);
const CODE = /^[A-Z0-9-]{1,12}$/;

const pick = <T extends string>(list: readonly T[], v: string | null): T | null =>
  list.find((x) => x === v) ?? null;

export function OrderHistory({
  storeId,
  locale,
  initial,
  initialDays,
  storeLocation,
}: {
  storeId: string;
  locale: Locale;
  /** First page for `initialDays` with no other filter. */
  initial: CursorPage<MerchantOrder>;
  initialDays: { from: string; to: string };
  storeLocation: LatLng;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const router = useRouter();
  const pathname = usePathname();
  const selected = useSearchParams().get('order');

  const [days, setDays] = useState(initialDays);
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const [type, setType] = useState<OrderType | null>(null);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [search, setSearch] = useState('');

  const range = historyRange(days.from, days.to);
  const code = search.trim().toUpperCase();
  const filters: Omit<OrderFilters, 'limit' | 'cursor'> = {
    ...(range ?? {}),
    ...(group ? { status: [...ORDER_GROUPS[group]] } : {}),
    ...(type ? { type } : {}),
    ...(payment ? { paymentMethod: payment } : {}),
    ...(CODE.test(code) ? { code } : {}),
  };
  const query: OrderFilters = {
    ...filters,
    limit: HISTORY_ROWS_PER_PAGE,
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const untouched =
    days.from === initialDays.from &&
    days.to === initialDays.to &&
    !group &&
    !type &&
    !payment &&
    !code &&
    !pages.cursor;
  const list = useQuery({
    queryKey: queryKeys.orders.list({ merchantId: storeId, history: true, ...query }),
    queryFn: ({ signal }) => api.merchantOrders.list(storeId, query, signal),
    enabled: range !== null,
    placeholderData: keepPreviousData,
    ...(untouched ? { initialData: initial } : {}),
  });

  const exportCsv = useMutation({
    mutationFn: () => api.merchantOrders.exportCsv(storeId, filters),
    onSuccess: (csv) => downloadBlob(`orders-${days.from}-to-${days.to}.csv`, csv),
  });

  const open = (o: MerchantOrder) => router.replace(`${pathname}?order=${o.id}`, { scroll: false });
  const close = () => router.replace(pathname, { scroll: false });
  // Any change of filter starts again from the first page.
  const refilter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      pages.reset();
    };

  const columns = useMemo<ColumnDef<MerchantOrder, unknown>[]>(
    () => [
      {
        id: 'order',
        header: t('orders.history.order'),
        cell: ({ row: { original: o } }) => (
          <div className="flex flex-col items-start gap-1">
            <button
              type="button"
              className="whitespace-nowrap font-medium text-primary underline-offset-2 hover:underline"
              aria-label={t('orders.board.open', { code: o.code })}
              onClick={() => open(o)}
            >
              {o.code}
            </button>
            <OrderBadges order={o} locale={locale} />
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'placed',
        header: t('orders.history.placed'),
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
        id: 'customer',
        header: t('orders.history.customer'),
        cell: ({ row: { original: o } }) =>
          o.customerFirstName ?? (o.type === 'pos' ? t('orders.history.walkIn') : ''),
      },
      {
        id: 'type',
        header: t('orders.history.type'),
        cell: ({ row }) => t(`orders.history.types.${row.original.type}`),
      },
      {
        id: 'payment',
        header: t('orders.history.payment'),
        cell: ({ row }) => t(`orders:paymentMethod.${row.original.paymentMethod}`),
      },
      {
        id: 'total',
        header: t('orders.history.total'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.pricing.totalCentavos)}
          </span>
        ),
        enableHiding: false,
      },
      {
        id: 'status',
        header: t('orders.history.status'),
        cell: ({ row }) => t(`orders:status.${row.original.status}`),
        enableHiding: false,
      },
    ],
    // `open` only reads the path, which this page never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, locale],
  );

  const tableFilters: DataTableFilter[] = [
    {
      id: 'status',
      label: t('orders.history.status'),
      allLabel: t('orders.history.anyStatus'),
      options: ORDER_GROUP_NAMES.map((value) => ({
        value,
        label: t(`orders.history.groups.${value}`),
      })),
      value: group,
      onChange: refilter((v) => setGroup(pick(ORDER_GROUP_NAMES, v))),
    },
    {
      id: 'type',
      label: t('orders.history.type'),
      allLabel: t('orders.history.anyType'),
      options: TYPES.map((value) => ({ value, label: t(`orders.history.types.${value}`) })),
      value: type,
      onChange: refilter((v) => setType(pick(TYPES, v))),
    },
    {
      id: 'payment',
      label: t('orders.history.payment'),
      allLabel: t('orders.history.anyPayment'),
      options: PAYMENTS.map((value) => ({ value, label: t(`orders:paymentMethod.${value}`) })),
      value: payment,
      onChange: refilter((v) => setPayment(pick(PAYMENTS, v))),
    },
  ];
  const filtered = group || type || payment || code;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <DayInput
          id="history-from"
          label={t('orders.history.from')}
          value={days.from}
          onChange={refilter((from: string) => setDays((d) => ({ ...d, from })))}
        />
        <DayInput
          id="history-to"
          label={t('orders.history.to')}
          value={days.to}
          onChange={refilter((to: string) => setDays((d) => ({ ...d, to })))}
        />
      </div>
      <FormError>
        {range === null
          ? t('orders.history.badRange')
          : list.error
            ? errorText(list.error)
            : exportCsv.error
              ? errorText(exportCsv.error)
              : null}
      </FormError>
      <DataTable
        caption={t('orders.history.caption')}
        columns={columns}
        data={range ? (list.data?.items ?? []) : []}
        getRowId={(o) => o.id}
        loading={range !== null && list.isPending}
        hasNextPage={Boolean(range && list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        search={search}
        onSearchChange={refilter(setSearch)}
        filters={tableFilters}
        onExport={
          range && !exportCsv.isPending
            ? () =>
                exportCsv.mutateAsync().then(
                  () => undefined,
                  () => undefined,
                )
            : undefined
        }
        labels={{
          search: t('orders.history.search'),
          columns: t('orders.history.columns'),
          exportCsv: t('orders.history.export'),
          previous: t('orders.history.previous'),
          next: t('orders.history.next'),
          noResults: t(filtered ? 'orders.history.noMatch' : 'orders.history.empty'),
          sortBy: (column) => t('orders.history.sortBy', { column }),
        }}
      />
      {selected ? (
        <OrderPanel
          key={selected}
          storeId={storeId}
          orderId={selected}
          storeLocation={storeLocation}
          locale={locale}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

/** A Manila calendar day; ignores half-typed dates. */
function DayInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (day: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value && e.target.validity.valid) onChange(e.target.value);
        }}
        onBlur={() => setDraft(value)}
      />
    </div>
  );
}
