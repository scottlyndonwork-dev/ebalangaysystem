'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { LatLng } from '@ebalangay/shared';
import { Sheet, Skeleton, StatusPill } from '@ebalangay/ui-web';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useLiveSocket } from '@/components/shell/live-updates';
import { supportPath } from '@/lib/support';
import { OrderActions } from './order-actions';
import { OrderBadges } from './order-card';
import { OrderChat } from './order-chat';
import {
  OrderCustomer,
  OrderItems,
  OrderPayment,
  OrderReplacements,
  OrderTimelineList,
  placedText,
} from './order-details';
import { OrderRider } from './order-rider';

const POLL_MS = 20_000;

/** Everything about one order, next to the board. */
export function OrderPanel({
  storeId,
  orderId,
  storeLocation,
  locale,
  onClose,
}: {
  storeId: string;
  orderId: string;
  storeLocation: LatLng;
  locale: Locale;
  onClose: () => void;
}) {
  const { t } = useTranslation(['merchant', 'orders']);
  const api = useApiClient();
  const live = useLiveSocket();
  // Order events refetch these by their keys; without a connection they poll.
  const poll = live ? false : POLL_MS;
  const order = useQuery({
    queryKey: queryKeys.orders.detail(orderId),
    queryFn: ({ signal }) => api.merchantOrders.get(storeId, orderId, signal),
    refetchInterval: poll,
  });
  const timeline = useQuery({
    queryKey: queryKeys.orders.timeline(orderId),
    queryFn: ({ signal }) => api.merchantOrders.timeline(storeId, orderId, signal),
    refetchInterval: poll,
  });
  const o = order.data;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={o ? t('orders.panel.title', { code: o.code }) : t('orders.panel.loading')}
      description={
        o ? (
          <span className="flex flex-col gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <StatusPill status={o.status} label={t(`orders:status.${o.status}`)} />
              <span>{t('orders.panel.placedAt', { time: placedText(o, locale) })}</span>
            </span>
            <OrderBadges order={o} locale={locale} />
          </span>
        ) : undefined
      }
      closeLabel={t('orders.panel.close')}
    >
      {order.isError ? (
        <p role="alert" className="text-sm">
          {t('orders.panel.notFound')}
        </p>
      ) : !o ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-32" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <>
          <OrderActions storeId={storeId} order={o} />
          <OrderItems order={o} />
          <OrderCustomer order={o} />
          <OrderPayment order={o} />
          <OrderRider storeId={storeId} order={o} store={storeLocation} locale={locale} />
          <OrderReplacements order={o} />
          {timeline.data ? (
            <OrderTimelineList entries={timeline.data.entries} locale={locale} />
          ) : null}
          {o.customerId ? <OrderChat order={o} locale={locale} /> : null}
          <Link
            href={supportPath(storeId, `new?order=${encodeURIComponent(o.id)}`)}
            className="self-start text-sm font-medium text-primary hover:underline"
          >
            {t('support.form.reportOrder')}
          </Link>
        </>
      )}
    </Sheet>
  );
}
