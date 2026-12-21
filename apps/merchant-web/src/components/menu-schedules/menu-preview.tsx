'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos, type ProductCategory } from '@ebalangay/shared';
import { Button, Input, Label, Select } from '@ebalangay/ui-web';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { DAY_ORDER } from '@/lib/hours';
import { dayKey, menuSections } from '@/lib/menu-schedules';
import { useErrorText } from '@/lib/use-error-text';

/** The menu as customers see it at a day and time; starts with right now. */
export function MenuPreview({
  storeId,
  categories,
  now,
}: {
  storeId: string;
  categories: readonly ProductCategory[];
  now: { dayOfWeek: number; time: string };
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const errorText = useErrorText();
  const [at, setAt] = useState(now);
  // A time being typed is empty for a moment; the menu waits for a whole one.
  const [draft, setDraft] = useState(now.time);
  const menu = useQuery({
    queryKey: queryKeys.products.categories(storeId),
    queryFn: ({ signal }) => api.categories.all(storeId, signal),
    initialData: [...categories],
  });
  const preview = useInfiniteQuery({
    queryKey: queryKeys.products.menuPreview(storeId, at),
    queryFn: ({ pageParam, signal }) =>
      api.menuSchedules.preview(
        storeId,
        { ...at, limit: 100, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
  const pages = preview.data?.pages;
  const sections = menuSections(menu.data, pages?.flatMap((p) => p.items) ?? []);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-44 flex-col gap-1.5">
          <Label htmlFor="preview-day">{t('schedules.preview.day')}</Label>
          <Select
            id="preview-day"
            value={String(at.dayOfWeek)}
            onValueChange={(v) => setAt({ ...at, dayOfWeek: Number(v) })}
            options={DAY_ORDER.map((d) => ({ value: String(d), label: t(`days.${dayKey(d)}`) }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="preview-time">{t('schedules.preview.time')}</Label>
          <Input
            id="preview-time"
            type="time"
            className="w-36"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value) setAt({ ...at, time: e.target.value });
            }}
            onBlur={() => setDraft(at.time)}
          />
        </div>
      </div>
      <FormError>{preview.error ? errorText(preview.error) : null}</FormError>
      {preview.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('common:state.loading')}
        </p>
      ) : null}
      {pages ? (
        <div aria-busy={preview.isPlaceholderData} className="flex flex-col gap-4">
          {pages[0]?.isStoreOpen === false ? (
            <p className="rounded-md bg-accent-soft px-3 py-2 text-sm">
              {t('schedules.preview.closed')}
            </p>
          ) : null}
          {sections.map(({ category, products }) => (
            <div key={category?.id ?? 'none'}>
              <h3 className="mb-1 break-words text-sm font-semibold">
                {category?.name ?? t('catalog.products.noCategory')}
              </h3>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {products.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 border-b py-1.5 text-sm">
                    <span className="min-w-0 break-words">{p.name}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatCentavos(p.basePriceCentavos)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {sections.length || preview.hasNextPage ? null : (
            <p className="text-sm text-muted-foreground">{t('schedules.preview.empty')}</p>
          )}
          {preview.hasNextPage ? (
            <Button
              variant="outline"
              className="self-start"
              disabled={preview.isFetchingNextPage}
              onClick={() => void preview.fetchNextPage()}
            >
              {t('schedules.preview.more')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
