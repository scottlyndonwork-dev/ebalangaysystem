'use client';
import { isApiClientError, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  replyTicketInputSchema,
  type Ticket,
  type TicketMessage,
  type UploadedPhoto,
} from '@ebalangay/shared';
import { Button, Card, Label, Textarea } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { Pill } from '@/components/finance/parts';
import { formatDateTime } from '@/lib/format';
import { canReply, MESSAGES_PER_PAGE, TICKET_TONE } from '@/lib/support';
import { useErrorText } from '@/lib/use-error-text';
import { PhotoPicker } from './photo-picker';

const k = 'support.detail';

/** One ticket: what it is about, the conversation oldest first, and a reply box. */
export function TicketThread({
  locale,
  initialTicket,
  initialMessages,
  justSent,
}: {
  locale: Locale;
  initialTicket: Ticket;
  /** Newest page, as the API sends it. */
  initialMessages: CursorPage<TicketMessage>;
  justSent: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const id = initialTicket.id;
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [invalid, setInvalid] = useState(false);

  const ticket = useQuery({
    queryKey: queryKeys.support.ticket(id),
    queryFn: ({ signal }) => api.support.ticket(id, signal),
    initialData: initialTicket,
  }).data;
  const messages = useInfiniteQuery({
    queryKey: queryKeys.support.messages(id),
    queryFn: ({ pageParam, signal }) =>
      api.support.messages(
        id,
        { limit: MESSAGES_PER_PAGE, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    initialData: { pages: [initialMessages], pageParams: [null] },
  });
  // Pages come newest first; the thread reads oldest first.
  const thread = [...(messages.data?.pages.flatMap((p) => p.items) ?? [])].reverse();

  const reply = useMutation({
    mutationFn: () =>
      api.support.reply(id, {
        body: body.trim(),
        attachmentFileKeys: photos.map((p) => p.fileKey),
      }),
    onSuccess: async () => {
      setBody('');
      setPhotos([]);
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.support.ticket(id) }),
        qc.invalidateQueries({ queryKey: queryKeys.support.tickets().slice(0, -1) }),
      ]);
    },
  });
  const replyError = (err: unknown) =>
    isApiClientError(err) && err.code === 'CONFLICT' ? t(`${k}.closed`) : errorText(err);

  const send = () => {
    if (!replyTicketInputSchema.safeParse({ body }).success) {
      setInvalid(true);
      return;
    }
    reply.mutate();
  };

  const waitingFirstReply =
    !ticket.firstRespondedAt && ticket.firstResponseDueAt && ticket.status === 'open';

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {justSent ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {t(`${k}.sent`)}
        </p>
      ) : null}
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{ticket.subject}</h2>
          <Pill tone={TICKET_TONE[ticket.status]}>{t(`support.statuses.${ticket.status}`)}</Pill>
        </div>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{ticket.code}</span>
          <span>{t(`support.categories.${ticket.category}`)}</span>
          {ticket.orderCode ? (
            <span>
              {t('support.tickets.order')}: {ticket.orderCode}
            </span>
          ) : null}
          <span>{t(`${k}.opened`, { date: formatDateTime(ticket.createdAt, locale) })}</span>
          {ticket.resolvedAt ? (
            <span>{t(`${k}.resolvedOn`, { date: formatDateTime(ticket.resolvedAt, locale) })}</span>
          ) : null}
        </p>
        {waitingFirstReply && ticket.firstResponseDueAt ? (
          <p className="text-sm">
            {t(`${k}.replyBy`, { date: formatDateTime(ticket.firstResponseDueAt, locale) })}
          </p>
        ) : null}
      </Card>

      {messages.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          disabled={messages.isFetchingNextPage}
          onClick={() => void messages.fetchNextPage()}
        >
          {t(`${k}.older`)}
        </Button>
      ) : null}
      <FormError>{messages.error ? errorText(messages.error) : null}</FormError>
      <ol className="flex flex-col gap-3">
        {thread.map((m) => (
          <Message key={m.id} message={m} locale={locale} />
        ))}
      </ol>

      {canReply(ticket.status) ? (
        <form
          className="flex flex-col gap-3 rounded-lg border p-4"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Label htmlFor="ticket-reply">{t(`${k}.replyLabel`)}</Label>
          <Textarea
            id="ticket-reply"
            rows={4}
            maxLength={4000}
            value={body}
            aria-invalid={invalid || undefined}
            onChange={(e) => {
              setBody(e.target.value);
              setInvalid(false);
            }}
          />
          {invalid ? <p className="text-sm text-danger">{t('support.form.bodyInvalid')}</p> : null}
          <PhotoPicker photos={photos} onChange={setPhotos} disabled={reply.isPending} />
          <FormError>{reply.error ? replyError(reply.error) : null}</FormError>
          <Button type="submit" className="self-start" disabled={reply.isPending}>
            {reply.isPending ? t('support.form.sending') : t(`${k}.send`)}
          </Button>
        </form>
      ) : (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">{t(`${k}.closed`)}</p>
      )}
    </div>
  );
}

function Message({ message: m, locale }: { message: TicketMessage; locale: Locale }) {
  const { t } = useTranslation('merchant');
  // Support staff come without an author id; everything else here is the requester's own.
  const mine = m.authorId !== null;
  return (
    <li
      className={
        mine
          ? 'ml-8 flex flex-col gap-1.5 rounded-lg bg-primary-soft p-3'
          : 'mr-8 flex flex-col gap-1.5 rounded-lg border p-3'
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{mine ? t(`${k}.you`) : t(`${k}.team`)}</span>
        <time dateTime={m.createdAt}>{formatDateTime(m.createdAt, locale)}</time>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
      {m.attachmentUrls.length ? (
        <ul className="flex flex-wrap gap-2">
          {m.attachmentUrls.map((url, i) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer">
                {/* A signed link that expires: no next/image. */}
                <img
                  src={url}
                  alt={t(`${k}.photo`, { n: i + 1 })}
                  className="size-20 rounded-md border object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
