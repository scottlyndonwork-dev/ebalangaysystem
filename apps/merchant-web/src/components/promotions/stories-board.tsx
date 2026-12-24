'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { CursorPage, Story } from '@ebalangay/shared';
import { Button, ConfirmDialog } from '@ebalangay/ui-web';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing, Link2, Plus } from 'lucide-react';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { followerShare, STORIES_PER_PAGE } from '@/lib/stories';
import { useErrorText } from '@/lib/use-error-text';
import { Countdown } from './countdown';
import { StoryEditor } from './story-editor';

/** The store's live stories with their reach, newest first. */
export function StoriesBoard({
  storeId,
  initial,
}: {
  storeId: string;
  initial: CursorPage<Story>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const k = 'promotions.stories';
  const base = { limit: STORIES_PER_PAGE };

  const list = useInfiniteQuery({
    queryKey: queryKeys.merchants.stories(storeId),
    queryFn: ({ pageParam, signal }) =>
      api.stories.list(storeId, pageParam ? { ...base, cursor: pageParam } : base, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    initialData: { pages: [initial], pageParams: [null] },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.merchants.stories(storeId) });
  const remove = useMutation({
    mutationFn: (id: string) => api.stories.remove(storeId, id),
    onSuccess: () => {
      setDone(t(`${k}.removed`));
      void refresh();
    },
  });
  const stories = list.data.pages.flatMap((p) => p.items);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
        <Button onClick={() => setAdding(true)}>
          <Plus /> {t(`${k}.add`)}
        </Button>
      </div>
      {done ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {done}
        </p>
      ) : null}
      <FormError>
        {list.error ? errorText(list.error) : remove.error ? errorText(remove.error) : null}
      </FormError>
      {stories.length ? (
        <ul
          aria-label={t(`${k}.list`)}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
        >
          {stories.map((s) => {
            const share = followerShare(s);
            return (
              <li key={s.id} className="flex flex-col overflow-hidden rounded-lg border">
                {s.mediaType === 'image' ? (
                  <img
                    src={s.mediaUrl}
                    alt={s.caption ?? t(`${k}.photoAlt`)}
                    className="aspect-[9/16] w-full bg-muted object-cover"
                  />
                ) : (
                  <video
                    src={s.mediaUrl}
                    aria-label={s.caption ?? t(`${k}.videoLabel`)}
                    className="aspect-[9/16] w-full bg-muted object-cover"
                    preload="metadata"
                    muted
                    controls
                  />
                )}
                <div className="flex flex-1 flex-col gap-1 p-3 text-sm">
                  {s.caption ? <p className="line-clamp-2 font-medium">{s.caption}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    <Countdown
                      until={s.expiresAt}
                      label={(time) => t(`${k}.goneIn`, { time })}
                      doneLabel={t(`${k}.gone`)}
                    />
                  </p>
                  <p className="tabular-nums">{t(`${k}.views`, { count: s.viewCount })}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {t(`${k}.followerViews`, { count: s.followerViewCount })}
                    {share !== null ? ` · ${t(`${k}.followerShare`, { percent: share })}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {s.notified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                        <BellRing className="size-3" aria-hidden /> {t(`${k}.notified`)}
                      </span>
                    ) : null}
                    {s.productId ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                        <Link2 className="size-3" aria-hidden /> {t(`${k}.linked`)}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-auto pt-2">
                    <ConfirmDialog
                      trigger={
                        <Button variant="ghost" size="sm" disabled={remove.isPending}>
                          {t(`${k}.remove`)}
                        </Button>
                      }
                      title={t(`${k}.removeTitle`)}
                      description={t(`${k}.removeBody`)}
                      confirmLabel={t(`${k}.remove`)}
                      cancelLabel={t('common:actions.cancel')}
                      destructive
                      onConfirm={() => remove.mutate(s.id)}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t(`${k}.empty`)}
        </p>
      )}
      {list.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t(`${k}.more`)}
        </Button>
      ) : null}
      {adding ? (
        <StoryEditor
          storeId={storeId}
          onClose={() => setAdding(false)}
          onPosted={(story) => {
            setAdding(false);
            setDone(t(story.notified ? `${k}.postedNotified` : `${k}.posted`));
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}
