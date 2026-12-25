'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  formatCentavos,
  type InvoiceStatus,
  invoiceStatusSchema,
  type MerchantBilling,
  type MerchantInvoice,
  merchantPlanCodeSchema,
} from '@ebalangay/shared';
import { Button, type ColumnDef, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Section } from '@/components/analytics/analytics-tables';
import { FormError } from '@/components/code-form';
import { FINANCE_ROWS_PER_PAGE, openSignedLink } from '@/lib/finance';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Money, Pill, useTableLabels } from './parts';

const k = 'finance.plan';
const PLAN_TONE = { trialing: 'muted', active: 'good', past_due: 'bad' } as const;
const INVOICE_TONE = { open: 'bad', paid: 'good', void: 'muted' } as const;

/** The plan, what is owed for it, and its invoices. */
export function PlanBilling({
  storeId,
  locale,
  billing,
  initialInvoices,
}: {
  storeId: string;
  locale: Locale;
  billing: MerchantBilling;
  initialInvoices: CursorPage<MerchantInvoice>;
}) {
  const { t } = useTranslation('merchant');
  const { plan } = billing;
  const planName = useCallback(
    (code: string) => {
      const known = merchantPlanCodeSchema.safeParse(code);
      return known.success ? t(`apply.plan.${known.data}`) : code;
    },
    [t],
  );

  return (
    <div className="flex flex-col gap-4">
      <Section title={t(`${k}.title`)} hint={t(`${k}.fromBalance`)}>
        {plan ? (
          <div className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold">{planName(plan.code)}</span>
              <Pill tone={PLAN_TONE[plan.status]}>{t(`${k}.statuses.${plan.status}`)}</Pill>
              {plan.priceCentavos > 0 ? (
                <span className="text-muted-foreground">
                  {t('apply.plan.perMonth', { price: formatCentavos(plan.priceCentavos) })}
                </span>
              ) : null}
            </div>
            <span className="text-muted-foreground">
              {t(`${k}.since`, { date: formatDate(plan.periodStart, locale) })}
            </span>
            <span>
              {plan.renewsAt
                ? t(`${k}.renews`, {
                    date: formatDate(plan.renewsAt, locale),
                    amount: formatCentavos(plan.priceCentavos),
                  })
                : t(`${k}.free`)}
            </span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.none`)}</p>
        )}
        {billing.amountDueCentavos > 0 ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(`${k}.pastDue`, { amount: formatCentavos(billing.amountDueCentavos) })}
          </p>
        ) : null}
      </Section>
      <Section title={t(`${k}.invoices`)}>
        <InvoicesTable
          storeId={storeId}
          locale={locale}
          initial={initialInvoices}
          planName={planName}
        />
      </Section>
    </div>
  );
}

function InvoicesTable({
  storeId,
  locale,
  initial,
  planName,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<MerchantInvoice>;
  planName: (code: string) => string;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [status, setStatus] = useState<InvoiceStatus | null>(null);
  const labels = useTableLabels(t(`${k}.empty`));
  const query = {
    limit: FINANCE_ROWS_PER_PAGE,
    ...(status ? { status } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.invoices(storeId, query),
    queryFn: ({ signal }) => api.merchantFinance.invoices(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(!status && !pages.cursor ? { initialData: initial } : {}),
  });
  const pdf = useMutation({
    mutationFn: (i: MerchantInvoice) =>
      openSignedLink(() => api.merchantFinance.invoicePdf(storeId, i.id)),
  });

  const columns = useMemo<ColumnDef<MerchantInvoice, unknown>[]>(
    () => [
      {
        id: 'number',
        header: t(`${k}.number`),
        cell: ({ row: { original: i } }) => (
          <div className="flex flex-col">
            <span className="whitespace-nowrap font-medium">{i.number}</span>
            {i.plan ? (
              <span className="text-xs text-muted-foreground">{planName(i.plan)}</span>
            ) : null}
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'period',
        header: t(`${k}.period`),
        cell: ({ row: { original: i } }) =>
          i.periodStart && i.periodEnd ? (
            <span className="whitespace-nowrap">
              {formatDate(i.periodStart, locale)} – {formatDate(i.periodEnd, locale)}
            </span>
          ) : null,
      },
      {
        id: 'issued',
        header: t(`${k}.issued`),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatDate(row.original.createdAt, locale)}</span>
        ),
      },
      {
        id: 'amount',
        header: t(`${k}.amount`),
        cell: ({ row }) => <Money centavos={row.original.amountCentavos} />,
        enableHiding: false,
      },
      {
        id: 'status',
        header: t(`${k}.status`),
        cell: ({ row: { original: i } }) => (
          <Pill tone={INVOICE_TONE[i.status]}>{t(`${k}.invoiceStatuses.${i.status}`)}</Pill>
        ),
      },
      {
        id: 'pdf',
        header: '',
        cell: ({ row: { original: i } }) => (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t(`${k}.pdfNamed`, { number: i.number })}
            disabled={pdf.isPending}
            onClick={() => pdf.mutate(i)}
          >
            <FileText className="size-4" aria-hidden />
            {t(`${k}.pdf`)}
          </Button>
        ),
        enableHiding: false,
      },
    ],
    // Only the pending state of the mutation matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, locale, planName, pdf.isPending],
  );

  return (
    <div className="flex flex-col gap-2">
      <FormError>
        {list.error ? errorText(list.error) : pdf.error ? t(`${k}.pdfFailed`) : null}
      </FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(i) => i.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t(`${k}.status`),
            allLabel: t('finance.table.filterAll'),
            options: invoiceStatusSchema.options.map((value) => ({
              value,
              label: t(`${k}.invoiceStatuses.${value}`),
            })),
            value: status,
            onChange: (v) => {
              setStatus(invoiceStatusSchema.options.find((s) => s === v) ?? null);
              pages.reset();
            },
          },
        ]}
        labels={labels}
      />
    </div>
  );
}
