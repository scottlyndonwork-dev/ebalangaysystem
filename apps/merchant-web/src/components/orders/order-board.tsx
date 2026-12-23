'use client';
import { type OrderFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  type LatLng,
  type MerchantOrder,
  startOfManilaDay,
} from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useLiveSocket } from '@/components/shell/live-updates';
import { chime } from '@/lib/order-alert';
import {
  activeBoardQuery,
  BOARD_COLUMNS,
  BOARD_LIMIT,
  BOARD_POLL_MS,
  COMPLETED_LIMIT,
  groupBoard,
  RING_AGAIN_MS,
} from '@/lib/orders';
import { OrderCard } from './order-card';
import { OrderPanel } from './order-panel';

/** The minute hand for "x min ago"; ticks every 30 s. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function OrderBoard({
  storeId,
  locale,
  initialActive,
  initialCompleted,
  storeLocation,
}: {
  storeId: string;
  locale: Locale;
  initialActive: CursorPage<MerchantOrder>;
  initialCompleted: CursorPage<MerchantOrder>;
  storeLocation: LatLng;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const live = useLiveSocket();
  const now = useNow();
  const router = useRouter();
  const pathname = usePathname();
  const selected = useSearchParams().get('order');
  const poll = live ? false : BOARD_POLL_MS;

  const activeQuery: OrderFilters = activeBoardQuery;
  const active = useQuery({
    queryKey: queryKeys.orders.list({ merchantId: storeId, board: 'active' }),
    queryFn: ({ signal }) => api.merchantOrders.list(storeId, activeQuery, signal),
    initialData: initialActive,
    refetchInterval: poll,
  });
  // Today in Manila; a new day starts with an empty column after the next fetch.
  const today = startOfManilaDay(new Date(now)).toISOString();
  const doneQuery: OrderFilters = { status: ['delivered'], from: today, limit: COMPLETED_LIMIT };
  const completed = useQuery({
    queryKey: queryKeys.orders.list({ merchantId: storeId, board: 'completed', from: today }),
    queryFn: ({ signal }) => api.merchantOrders.list(storeId, doneQuery, signal),
    initialData: initialCompleted,
    refetchInterval: poll,
  });

  const columns = useMemo(
    () => groupBoard(active.data.items, completed.data.items),
    [active.data, completed.data],
  );

  // New orders keep ringing until someone opens or answers them.
  const waiting = columns.new.length;
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => chime(), RING_AGAIN_MS);
    return () => clearInterval(id);
  }, [waiting]);

  const open = (o: MerchantOrder) => router.replace(`${pathname}?order=${o.id}`, { scroll: false });
  const close = () => router.replace(pathname, { scroll: false });

  return (
    <div className="flex flex-col gap-3">
      {live ? null : (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          {t('orders.board.offline')}
        </p>
      )}
      {active.data.nextCursor ? (
        <p className="rounded-md bg-accent-soft px-3 py-2 text-sm" role="status">
          {t('orders.board.more', { count: BOARD_LIMIT })}
        </p>
      ) : null}
      <div className="grid auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
        {BOARD_COLUMNS.map((col) => (
          <section
            key={col}
            aria-labelledby={`col-${col}`}
            className={cn(
              'flex min-h-48 flex-col gap-2 rounded-lg bg-muted/60 p-2',
              col === 'new' && columns.new.length > 0 && 'bg-primary-soft',
            )}
          >
            <h2
              id={`col-${col}`}
              className="flex items-center justify-between px-1 text-sm font-semibold"
            >
              {t(`orders.board.columns.${col}`)}
              <span className="rounded-full bg-background px-2 text-xs" aria-hidden>
                {columns[col].length}
              </span>
            </h2>
            {columns[col].length ? (
              <ul className="flex flex-col gap-2">
                {columns[col].map((o) => (
                  <li key={o.id}>
                    <OrderCard order={o} now={now} locale={locale} onOpen={open} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-1 py-4 text-center text-sm text-muted-foreground">
                {t('orders.board.empty')}
              </p>
            )}
          </section>
        ))}
      </div>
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
