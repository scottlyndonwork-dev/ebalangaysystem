'use client';
import { type FlashSaleFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type CursorPage, formatCentavos, type MerchantFlashSale } from '@ebalangay/shared';
import { Button, Card } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { FormError } from '@/components/code-form';
import { canJoin, isOpen, SALES_PER_PAGE } from '@/lib/flash-sales';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Countdown } from './countdown';
import { SaleItemsDialog } from './sale-items-dialog';
import { SaleCountdown, SaleStatus } from './sale-status';

/** Platform sales the store is invited to join, newest first. */
export function PlatformEvents({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<MerchantFlashSale>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<MerchantFlashSale | null>(null);
  const [leaving, setLeaving] = useState<MerchantFlashSale | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = 'promotions.events';

  const base: FlashSaleFilters = { scope: 'platform', limit: SALES_PER_PAGE };
  const list = useInfiniteQuery({
    queryKey: queryKeys.merchants.flashSales(storeId, base),
    queryFn: ({ pageParam, signal }) =>
      api.flashSales.list(storeId, pageParam ? { ...base, cursor: pageParam } : base, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    initialData: { pages: [initial], pageParams: [null] },
  });
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.flashSales(storeId).slice(0, -1) });

  const leave = useMutation({
    mutationFn: (s: MerchantFlashSale) => api.flashSales.leave(storeId, s.id),
    onSuccess: (s) => {
      setLeaving(null);
      setDone(t(`${k}.left`, { name: s.name }));
      void refresh();
    },
  });
  const sales = list.data.pages.flatMap((p) => p.items);

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-2xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
      {done ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {done}
        </p>
      ) : null}
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      {sales.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t(`${k}.empty`)}
        </p>
      ) : (
        <ul aria-label={t(`${k}.list`)} className="grid gap-3 lg:grid-cols-2">
          {sales.map((s) => {
            const joinable = canJoin(s);
            return (
              <li key={s.id}>
                <Card className="flex h-full flex-col gap-3 p-4" aria-label={s.name}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{s.name}</h2>
                    <SaleStatus status={s.status} />
                    {s.items ? (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                        {t(`${k}.joinedBadge`)}
                      </span>
                    ) : null}
                  </div>
                  {s.description ? <p className="text-sm">{s.description}</p> : null}
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">{t('promotions.discounts.schedule')}</dt>
                    <dd>
                      {t('promotions.discounts.window', {
                        start: formatDateTime(s.startsAt, locale),
                        end: formatDateTime(s.endsAt, locale),
                      })}
                      <span className="block text-xs text-muted-foreground">
                        <SaleCountdown sale={s} />
                      </span>
                    </dd>
                    <dt className="text-muted-foreground">{t(`${k}.minDiscount`)}</dt>
                    <dd>
                      {t('promotions.discounts.percentOff', { percent: s.minDiscountBps / 100 })}
                    </dd>
                    {isOpen(s.status) && s.joinBy ? (
                      <>
                        <dt className="text-muted-foreground">{t(`${k}.joinBy`)}</dt>
                        <dd>
                          {formatDateTime(s.joinBy, locale)}
                          <span className="block text-xs text-muted-foreground">
                            <Countdown
                              until={s.joinBy}
                              label={(time) => t(`${k}.joinLeft`, { time })}
                              doneLabel={t(`${k}.joinClosed`)}
                            />
                          </span>
                        </dd>
                      </>
                    ) : null}
                    {s.items ? (
                      <>
                        <dt className="text-muted-foreground">{t(`${k}.yourItems`)}</dt>
                        <dd>
                          {t(`${k}.itemsAt`, {
                            count: s.items.productIds.length,
                            percent: s.items.discountBps / 100,
                          })}
                          <span className="block text-xs text-muted-foreground">
                            {s.items.products.map((p) => p.name).join(', ')}
                          </span>
                        </dd>
                        <dt className="text-muted-foreground">{t(`${k}.results`)}</dt>
                        <dd>
                          {t(`${k}.resultsText`, {
                            orders: s.stats.orders,
                            units: s.stats.units,
                            saved: formatCentavos(s.stats.savedCentavos),
                          })}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  <div className="mt-auto flex flex-wrap gap-2">
                    {joinable ? (
                      <Button
                        size="sm"
                        variant={s.items ? 'outline' : 'default'}
                        aria-label={t(s.items ? `${k}.changeNamed` : `${k}.joinNamed`, {
                          name: s.name,
                        })}
                        onClick={() => setEditing(s)}
                      >
                        {t(s.items ? `${k}.change` : `${k}.join`)}
                      </Button>
                    ) : null}
                    {s.items && isOpen(s.status) ? (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={t(`${k}.leaveNamed`, { name: s.name })}
                        onClick={() => setLeaving(s)}
                      >
                        {t(`${k}.leave`)}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t(`${k}.more`)}
        </Button>
      ) : null}
      {editing ? (
        <SaleItemsDialog
          storeId={storeId}
          sale={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setDone(message);
            void refresh();
          }}
        />
      ) : null}
      {leaving ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setLeaving(null);
          }}
          title={t(`${k}.leaveTitle`, { name: leaving.name })}
          submitLabel={t(`${k}.leave`)}
          destructive
          busy={leave.isPending}
          error={leave.error ? errorText(leave.error) : null}
          onSubmit={() => leave.mutate(leaving)}
        >
          <p className="text-sm">{t(canJoin(leaving) ? `${k}.leaveBody` : `${k}.leaveBodyLate`)}</p>
        </ActionDialog>
      ) : null}
    </div>
  );
}
