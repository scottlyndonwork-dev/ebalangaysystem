'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  FOLLOWER_PUSH_BODY_MAX,
  FOLLOWER_PUSH_TITLE_MAX,
  type FollowerPush,
  type FollowerPushQuota,
} from '@ebalangay/shared';
import { Button, Input, Textarea } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Users } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { FormError } from '@/components/code-form';
import { formatDateTime } from '@/lib/format';
import {
  FOLLOWER_PUSHES_PER_PAGE,
  type MessageProblem,
  messagesLeft,
  toFollowerPushInput,
} from '@/lib/stories';
import { useErrorText } from '@/lib/use-error-text';
import { Field } from './fields';

/** Compose a push to followers (a few per day) and see what was sent. */
export function FollowerMessages({
  storeId,
  locale,
  initialQuota,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initialQuota: FollowerPushQuota;
  initial: CursorPage<FollowerPush>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const k = 'promotions.followers';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [problem, setProblem] = useState<MessageProblem | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const keys = queryKeys.merchants.followerPushes(storeId);
  const base = { limit: FOLLOWER_PUSHES_PER_PAGE };

  const quota = useQuery({
    queryKey: [...keys, 'quota'],
    queryFn: ({ signal }) => api.followerPushes.quota(storeId, signal),
    initialData: initialQuota,
  }).data;
  const history = useInfiniteQuery({
    queryKey: [...keys, 'list'],
    queryFn: ({ pageParam, signal }) =>
      api.followerPushes.list(storeId, pageParam ? { ...base, cursor: pageParam } : base, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    initialData: { pages: [initial], pageParams: [null] },
  });
  const send = useMutation({
    mutationFn: () => {
      const out = toFollowerPushInput({ title, body });
      if ('problem' in out) {
        setProblem(out.problem);
        throw new Error('invalid');
      }
      return api.followerPushes.send(storeId, out.input);
    },
    onSuccess: (sent) => {
      setDone(t(`${k}.form.sent`, { count: sent.recipientCount }));
      setTitle('');
      setBody('');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys }),
  });

  const left = messagesLeft(quota);
  const blocked = left === 0 || quota.followerCount === 0;
  const error = problem
    ? t(`${k}.form.errors.${problem}`)
    : send.error && send.error.message !== 'invalid'
      ? errorText(send.error)
      : null;
  const sent = history.data.pages.flatMap((p) => p.items);

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-2xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="follower-message-heading" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="follower-message-heading" className="text-base font-semibold">
              {t(`${k}.form.heading`)}
            </h2>
            <p className="flex items-center gap-1.5 text-sm" data-testid="follower-count">
              <Users className="size-4" aria-hidden />
              {t(`${k}.followers`, { count: quota.followerCount })}
            </p>
          </div>
          <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
            {quota.followerCount === 0
              ? t(`${k}.noFollowers`)
              : quota.nextAt
                ? t(`${k}.nextAt`, { time: formatDateTime(quota.nextAt, locale) })
                : t(`${k}.left`, { left, perDay: quota.perDay })}
          </p>
          {done ? (
            <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
              {done}
            </p>
          ) : null}
          <form
            className="flex flex-col gap-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setDone(null);
              send.mutate();
            }}
          >
            <Field
              id="follower-title"
              label={t(`${k}.form.title`)}
              hint={t(`${k}.form.charsLeft`, { count: FOLLOWER_PUSH_TITLE_MAX - title.length })}
            >
              <Input
                id="follower-title"
                value={title}
                maxLength={FOLLOWER_PUSH_TITLE_MAX}
                disabled={blocked}
                aria-describedby="follower-title-hint"
                onChange={(e) => {
                  setTitle(e.target.value);
                  setProblem(null);
                }}
              />
            </Field>
            <Field
              id="follower-body"
              label={t(`${k}.form.body`)}
              hint={t(`${k}.form.charsLeft`, { count: FOLLOWER_PUSH_BODY_MAX - body.length })}
            >
              <Textarea
                id="follower-body"
                value={body}
                rows={3}
                maxLength={FOLLOWER_PUSH_BODY_MAX}
                disabled={blocked}
                aria-describedby="follower-body-hint"
                onChange={(e) => {
                  setBody(e.target.value);
                  setProblem(null);
                }}
              />
            </Field>
            {title.trim() || body.trim() ? (
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t(`${k}.form.preview`)}
                </span>
                <div className="rounded-lg border bg-card p-3 text-sm shadow-sm">
                  <p className="font-semibold">{title.trim()}</p>
                  <p className="text-muted-foreground">{body.trim()}</p>
                </div>
              </div>
            ) : null}
            <FormError>{error}</FormError>
            <Button type="submit" className="self-start" disabled={blocked || send.isPending}>
              <Send /> {t(`${k}.form.send`)}
            </Button>
          </form>
        </section>
        <section aria-labelledby="follower-history-heading" className="flex flex-col gap-3">
          <h2 id="follower-history-heading" className="text-base font-semibold">
            {t(`${k}.history.heading`)}
          </h2>
          <FormError>{history.error ? errorText(history.error) : null}</FormError>
          {sent.length ? (
            <ul className="flex flex-col divide-y rounded-lg border">
              {sent.map((m) => (
                <li key={m.id} className="flex flex-col gap-0.5 p-3 text-sm">
                  <p className="font-medium">{m.title}</p>
                  <p className="text-muted-foreground">{m.body}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(m.createdAt, locale)} ·{' '}
                    {t(`${k}.history.sentTo`, { count: m.recipientCount })}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t(`${k}.history.empty`)}</p>
          )}
          {history.hasNextPage ? (
            <Button
              variant="outline"
              className="self-start"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              {t(`${k}.history.more`)}
            </Button>
          ) : null}
        </section>
      </div>
    </div>
  );
}
