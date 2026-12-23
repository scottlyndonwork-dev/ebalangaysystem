'use client';
import { queryKeys, useApiClient, useSocketEvent } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { isTerminalStatus, type MerchantOrder, SocketEvent } from '@ebalangay/shared';
import { Button, cn, Label, Textarea } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useLiveSocket, WithSocket } from '@/components/shell/live-updates';
import { formatClock } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { PanelSection } from './order-details';

const PAGE = 30;
const POLL_MS = 15_000;

/** New messages arrive in the store room; this only refetches the open conversation. */
function ChatFeed({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  useSocketEvent(
    SocketEvent.ORDER_CHAT_MESSAGE,
    (e) => {
      if (e.id === orderId) void qc.invalidateQueries({ queryKey: queryKeys.orders.chat(orderId) });
    },
    { invalidate: false },
  );
  return null;
}

/** The store's conversation with the customer about one order. */
export function OrderChat({ order: o, locale }: { order: MerchantOrder; locale: Locale }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const live = useLiveSocket();
  const errorText = useErrorText();
  const id = useId();
  const [text, setText] = useState('');
  const open = !isTerminalStatus(o.status);

  const chat = useInfiniteQuery({
    queryKey: queryKeys.orders.chat(o.id),
    queryFn: ({ pageParam, signal }) =>
      api.orderChat.list(
        o.id,
        { channel: 'merchant', limit: PAGE, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: live || !open ? false : POLL_MS,
  });
  const send = useMutation({
    mutationFn: (body: string) => api.orderChat.send(o.id, { channel: 'merchant', body }),
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: queryKeys.orders.chat(o.id) });
    },
  });

  // Pages come newest first; show oldest at the top.
  const messages = (chat.data?.pages.flatMap((p) => p.items) ?? []).slice().reverse();
  return (
    <PanelSection title={t('orders.panel.chat')}>
      {chat.hasNextPage ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          disabled={chat.isFetchingNextPage}
          onClick={() => void chat.fetchNextPage()}
        >
          {t('orders.panel.older')}
        </Button>
      ) : null}
      {messages.length ? (
        <ol className="flex max-h-72 flex-col gap-2 overflow-y-auto" aria-live="polite">
          {messages.map((m) => {
            const mine = m.senderRole !== 'customer';
            return (
              <li
                key={m.id}
                className={cn(
                  'max-w-[85%] rounded-lg px-3 py-2 text-sm',
                  mine ? 'self-end bg-primary-soft' : 'self-start bg-muted',
                )}
              >
                <span className="block text-xs text-muted-foreground">
                  {mine
                    ? t('orders.panel.fromStore')
                    : (o.customerFirstName ?? t('orders.panel.fromCustomer'))}
                  {' · '}
                  {formatClock(m.createdAt, locale)}
                </span>
                <span className="whitespace-pre-wrap break-words">{m.body}</span>
              </li>
            );
          })}
        </ol>
      ) : chat.isSuccess ? (
        <p className="text-sm text-muted-foreground">{t('orders.panel.chatEmpty')}</p>
      ) : null}
      {open ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate(text.trim());
          }}
        >
          <Label htmlFor={id} className="sr-only">
            {t('orders.panel.chatLabel')}
          </Label>
          <Textarea
            id={id}
            value={text}
            maxLength={1000}
            rows={2}
            placeholder={t('orders.panel.chatLabel')}
            onChange={(e) => setText(e.target.value)}
          />
          {send.error ? <FormError>{errorText(send.error)}</FormError> : null}
          <Button
            type="submit"
            size="sm"
            className="self-end"
            disabled={send.isPending || !text.trim()}
          >
            {t('orders.panel.send')}
          </Button>
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">{t('orders.panel.chatClosed')}</p>
      )}
      <WithSocket>
        <ChatFeed orderId={o.id} />
      </WithSocket>
    </PanelSection>
  );
}
