'use client';
import { queryKeys, type ReviewFilters, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  type MerchantReview,
  type RatingSummary,
  type RatingTrend,
  type ReviewFlagReason,
  reviewFlagReasonSchema,
} from '@ebalangay/shared';
import { Button, Label, LineChart, Select, Textarea } from '@ebalangay/ui-web';
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useId, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { FormError } from '@/components/code-form';
import { REVIEWS_PER_PAGE, TREND_WEEKS } from '@/lib/customers';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';

const REASONS = reviewFlagReasonSchema.options;
const RATINGS = ['5', '4', '3', '2', '1'] as const;

export function StoreReviews({
  storeId,
  locale,
  canReply,
  initialSummary,
  initialTrend,
  initialReviews,
}: {
  storeId: string;
  locale: Locale;
  /** Replying needs orders.manage. */
  canReply: boolean;
  initialSummary: RatingSummary;
  initialTrend: RatingTrend;
  initialReviews: CursorPage<MerchantReview>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [rating, setRating] = useState<number | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  const filtered = rating !== null || unanswered;

  const summary = useQuery({
    queryKey: queryKeys.merchants.reviews(storeId, { summary: true }),
    queryFn: ({ signal }) => api.merchantReviews.summary(storeId, signal),
    initialData: initialSummary,
  });
  const trend = useQuery({
    queryKey: queryKeys.merchants.reviews(storeId, { trend: TREND_WEEKS }),
    queryFn: ({ signal }) => api.merchantReviews.trend(storeId, TREND_WEEKS, signal),
    initialData: initialTrend,
  });
  const filters: ReviewFilters = {
    limit: REVIEWS_PER_PAGE,
    ...(rating !== null ? { rating } : {}),
    ...(unanswered ? { unanswered } : {}),
  };
  const list = useInfiniteQuery({
    queryKey: queryKeys.merchants.reviews(storeId, { list: true, ...filters }),
    queryFn: ({ pageParam, signal }) =>
      api.merchantReviews.list(
        storeId,
        { ...filters, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    ...(filtered
      ? {}
      : {
          initialData: {
            pages: [initialReviews],
            pageParams: [null],
          } satisfies InfiniteData<CursorPage<MerchantReview>, string | null>,
        }),
  });
  const reviews = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <RatingCard summary={summary.data} />
        <section
          aria-labelledby="trend-title"
          className="flex flex-col gap-2 rounded-lg border bg-background p-4"
        >
          <h2 id="trend-title" className="font-semibold">
            {t('reviews.trend')}
          </h2>
          {trend.data.weeks.some((w) => w.average !== null) ? (
            <>
              <LineChart
                data={trend.data.weeks}
                xKey="weekStart"
                series={[{ key: 'average', label: t('reviews.average') }]}
                valueFormatter={(v) => v.toFixed(1)}
                xFormatter={(d) => formatDate(d, locale)}
                height={200}
                ariaLabel={t('reviews.trendLabel')}
              />
              <table className="sr-only">
                <caption>{t('reviews.trendLabel')}</caption>
                <tbody>
                  {trend.data.weeks.map((w) => (
                    <tr key={w.weekStart}>
                      <th scope="row">{formatDate(w.weekStart, locale)}</th>
                      <td>{w.average?.toFixed(1) ?? '–'}</td>
                      <td>{t('reviews.count', { count: w.count })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t('reviews.trendEmpty')}
            </p>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <select
          aria-label={t('reviews.filter')}
          value={rating === null ? '' : String(rating)}
          onChange={(e) => setRating(e.target.value ? Number(e.target.value) : null)}
          className="h-10 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">{t('reviews.anyRating')}</option>
          {RATINGS.map((r) => (
            <option key={r} value={r}>
              {t('reviews.ratingOption', { count: Number(r) })}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={unanswered}
            onChange={(e) => setUnanswered(e.target.checked)}
          />
          {t('reviews.unanswered')}
        </label>
      </div>

      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      {list.isPending ? null : reviews.length ? (
        <ul className="flex flex-col gap-3" aria-label={t('reviews.title')}>
          {reviews.map((r) => (
            <li key={r.id}>
              <ReviewCard storeId={storeId} review={r} locale={locale} canReply={canReply} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border bg-background p-6 text-center text-sm text-muted-foreground">
          {t(filtered ? 'reviews.noMatch' : 'reviews.empty')}
        </p>
      )}
      {list.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('reviews.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

function Stars({ rating, className }: { rating: number; className?: string }) {
  const { t } = useTranslation('merchant');
  return (
    <span
      role="img"
      aria-label={t('reviews.starsLabel', { count: rating })}
      className={`flex ${className ?? ''}`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          className={`size-4 ${n <= rating ? 'fill-amber-500 text-amber-500' : 'text-border'}`}
        />
      ))}
    </span>
  );
}

function RatingCard({ summary: s }: { summary: RatingSummary }) {
  const { t } = useTranslation('merchant');
  const max = Math.max(1, ...Object.values(s.stars));
  return (
    <section
      aria-labelledby="rating-title"
      className="flex flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <h2 id="rating-title" className="font-semibold">
        {t('reviews.average')}
      </h2>
      {s.count ? (
        <>
          <div className="flex items-end gap-3">
            <span className="text-4xl font-semibold tabular-nums">{s.average.toFixed(1)}</span>
            <div className="flex flex-col gap-1 pb-1">
              <Stars rating={Math.round(s.average)} />
              <span className="text-sm text-muted-foreground">
                {t('reviews.count', { count: s.count })}
              </span>
            </div>
          </div>
          <ul className="flex flex-col gap-1">
            {([5, 4, 3, 2, 1] as const).map((n) => (
              <li
                key={n}
                className="flex items-center gap-2 text-sm"
                aria-label={t('reviews.starsRow', { stars: n, count: s.stars[n] })}
              >
                <span className="w-3 tabular-nums" aria-hidden>
                  {n}
                </span>
                <span className="h-2 flex-1 rounded-full bg-muted" aria-hidden>
                  <span
                    className="block h-2 rounded-full bg-amber-500"
                    style={{ width: `${(s.stars[n] / max) * 100}%` }}
                  />
                </span>
                <span className="w-8 text-right tabular-nums" aria-hidden>
                  {s.stars[n]}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('reviews.noRatings')}</p>
      )}
    </section>
  );
}

function ReviewCard({
  storeId,
  review: r,
  locale,
  canReply,
}: {
  storeId: string;
  review: MerchantReview;
  locale: Locale;
  canReply: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(r.merchantReply ?? '');
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReviewFlagReason>('spam');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.reviews(storeId).slice(0, -1) });

  const reply = useMutation({
    mutationFn: () => api.merchantReviews.reply(storeId, r.id, draft.trim()),
    onSuccess: () => {
      setEditing(false);
      setMessage(t('reviews.replied'));
      void refresh();
    },
  });
  const flag = useMutation({
    mutationFn: () =>
      api.merchantReviews.flag(r.id, { reason, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: () => {
      setReporting(false);
      setMessage(t('reviews.reported'));
      void refresh();
    },
  });

  return (
    <article
      aria-labelledby={`${id}-who`}
      className="flex flex-col gap-3 rounded-lg border bg-background p-4"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={`${id}-who`} className="font-medium">
          {r.authorName}
        </h3>
        <Stars rating={r.rating} />
        <time dateTime={r.createdAt} className="text-sm text-muted-foreground">
          {formatDate(r.createdAt, locale)}
        </time>
        <span className="text-sm text-muted-foreground">
          {t('reviews.order', { code: r.orderCode })}
        </span>
        {r.isHidden ? (
          <span
            className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium"
            title={t('reviews.hiddenHint')}
          >
            {t('reviews.hidden')}
          </span>
        ) : null}
        {r.flagged ? (
          <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
            {t('reviews.flagged')}
          </span>
        ) : null}
      </header>
      {r.comment ? <p className="whitespace-pre-line break-words">{r.comment}</p> : null}
      {r.photoUrls.length ? (
        <ul className="flex flex-wrap gap-2">
          {r.photoUrls.map((url, i) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer">
                <img
                  src={url}
                  alt={t('reviews.photo', { n: i + 1, name: r.authorName })}
                  className="size-20 rounded-md object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {r.merchantReply && !editing ? (
        <div className="rounded-md bg-surface p-3 text-sm">
          <p className="font-medium">{t('reviews.yourReply')}</p>
          <p className="whitespace-pre-line break-words">{r.merchantReply}</p>
        </div>
      ) : null}

      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) reply.mutate();
          }}
        >
          <Label htmlFor={`${id}-reply`}>{t('reviews.replyLabel', { name: r.authorName })}</Label>
          <Textarea
            id={`${id}-reply`}
            aria-describedby={`${id}-hint`}
            maxLength={1000}
            required
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {t('reviews.replyHint')}
          </p>
          {reply.error ? <FormError>{errorText(reply.error)}</FormError> : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={reply.isPending || !draft.trim()}>
              {t('reviews.saveReply')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setDraft(r.merchantReply ?? '');
              }}
            >
              {t('reviews.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canReply ? (
            <Button
              size="sm"
              variant={r.merchantReply ? 'outline' : 'default'}
              onClick={() => {
                reply.reset();
                setMessage(null);
                setEditing(true);
              }}
            >
              {t(r.merchantReply ? 'reviews.editReply' : 'reviews.reply')}
            </Button>
          ) : null}
          {!r.flagged && !r.isHidden ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                flag.reset();
                setMessage(null);
                setReporting(true);
              }}
            >
              {t('reviews.report')}
            </Button>
          ) : null}
        </div>
      )}
      {message ? (
        <p role="status" className="text-sm font-medium">
          {message}
        </p>
      ) : null}

      <ActionDialog
        open={reporting}
        onOpenChange={setReporting}
        title={t('reviews.reportTitle')}
        submitLabel={t('reviews.sendReport')}
        busy={flag.isPending}
        error={flag.error ? errorText(flag.error) : null}
        onSubmit={() => flag.mutate()}
      >
        <p className="text-sm">{t('reviews.reportBody')}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-reason`}>{t('reviews.reportReason')}</Label>
          <Select
            id={`${id}-reason`}
            value={reason}
            onValueChange={(v) => setReason(REASONS.find((x) => x === v) ?? 'other')}
            options={REASONS.map((x) => ({ value: x, label: t(`reviews.reasons.${x}`) }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-note`}>{t('reviews.reportNote')}</Label>
          <Textarea
            id={`${id}-note`}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </ActionDialog>
    </article>
  );
}
