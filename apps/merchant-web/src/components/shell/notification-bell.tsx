'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, cn, Popover, PopoverContent, PopoverTrigger, Skeleton } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';

const POLL_MS = 30_000;

export function NotificationBell({ locale }: { locale: Locale }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const [open, setOpen] = useState(false);
  const unread = useQuery({
    queryKey: queryKeys.notifications.unread(),
    queryFn: ({ signal }) => api.notifications.unreadCount(signal),
    refetchInterval: POLL_MS,
  });
  const count = unread.data?.count ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={count ? t('bell.unread', { count }) : t('bell.title')}
        >
          <Bell className="!size-5" />
          {count ? (
            <span
              aria-hidden
              className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white"
            >
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <NotificationList locale={locale} hasUnread={count > 0} />
      </PopoverContent>
    </Popover>
  );
}

/** Mounted only while the popover is open, so it loads fresh each time. */
function NotificationList({ locale, hasUnread }: { locale: Locale; hasUnread: boolean }) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const list = useInfiniteQuery({
    queryKey: queryKeys.notifications.list(),
    queryFn: ({ pageParam, signal }) =>
      api.notifications.list({ limit: 20, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 0,
  });
  const markRead = useMutation({
    mutationFn: api.notifications.markRead,
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notifications.all() }),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="flex max-h-[70dvh] flex-col">
      <div className="flex h-12 items-center justify-between border-b px-3">
        <h2 className="text-sm font-semibold">{t('bell.title')}</h2>
        {hasUnread ? (
          <Button
            variant="link"
            size="sm"
            className="px-0"
            disabled={markRead.isPending}
            onClick={() => markRead.mutate({ all: true })}
          >
            {t('bell.markAll')}
          </Button>
        ) : null}
      </div>
      <div className="overflow-y-auto">
        {list.isPending ? (
          <div className="flex flex-col gap-2 p-3">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : null}
        {list.isError ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center text-sm">
            <p role="alert">{errorText(list.error)}</p>
            <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
              {t('common:actions.retry')}
            </Button>
          </div>
        ) : null}
        {list.isSuccess && !items.length ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t('bell.empty')}</p>
        ) : null}
        <ul>
          {items.map((n) => (
            <li key={n.id} className="border-b last:border-0">
              <button
                type="button"
                disabled={Boolean(n.readAt)}
                onClick={() => markRead.mutate({ ids: [n.id] })}
                className={cn(
                  'block w-full px-3 py-2.5 text-left text-sm',
                  !n.readAt && 'bg-primary-soft hover:opacity-90',
                )}
              >
                <span className="block font-medium">{n.title}</span>
                <span className="block text-muted-foreground">{n.body}</span>
                <time dateTime={n.createdAt} className="text-xs text-muted-foreground">
                  {formatDateTime(n.createdAt, locale)}
                </time>
              </button>
            </li>
          ))}
        </ul>
        {list.hasNextPage ? (
          <Button
            variant="ghost"
            className="w-full"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('bell.more')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
