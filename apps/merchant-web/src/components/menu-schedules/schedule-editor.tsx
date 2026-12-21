'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MenuSchedule, ProductCategory } from '@ebalangay/shared';
import { Button, ConfirmDialog, Dialog } from '@ebalangay/ui-web';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import {
  dayKey,
  groupWindows,
  isWholeMenu,
  type MenuWindow,
  newWindow,
  toWindowForm,
  type WindowForm as WindowValues,
} from '@/lib/menu-schedules';
import { useErrorText } from '@/lib/use-error-text';
import { useTimeRange } from './use-time-range';
import { WeekGrid } from './week-grid';
import { WindowForm } from './window-form';

interface Editing {
  window: MenuWindow | null;
  values: WindowValues;
}

/** The week with its windows, and the same windows as a list. */
export function ScheduleEditor({
  storeId,
  schedules,
  categories,
  locale,
}: {
  storeId: string;
  schedules: readonly MenuSchedule[];
  categories: readonly ProductCategory[];
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  // Kept while the dialog closes, so its content doesn't change on the way out.
  const [editing, setEditing] = useState<Editing | null>(null);
  const [open, setOpen] = useState(false);
  const list = useQuery({
    queryKey: queryKeys.products.schedules(storeId),
    queryFn: ({ signal }) => api.menuSchedules.all(storeId, signal),
    initialData: [...schedules],
  });
  const menu = useQuery({
    queryKey: queryKeys.products.categories(storeId),
    queryFn: ({ signal }) => api.categories.all(storeId, signal),
    initialData: [...categories],
  });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.products.all() });
  const remove = useMutation({
    mutationFn: (w: MenuWindow) =>
      api.menuSchedules.saveWindow(storeId, { replaces: w.ids, window: null }),
    // Also after a failure: someone else may have changed the week.
    onSettled: refresh,
  });
  const windows = useMemo(() => groupWindows(list.data), [list.data]);

  const edit = (next: Editing) => {
    setEditing(next);
    setOpen(true);
  };
  const editWindow = (window: MenuWindow) => edit({ window, values: toWindowForm(window) });
  const error = remove.error ?? list.error;

  return (
    <div className="flex flex-col gap-4">
      <FormError>{error ? errorText(error) : null}</FormError>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => edit({ window: null, values: newWindow() })}>
          {t('schedules.add')}
        </Button>
        <p className="text-sm text-muted-foreground">{t('schedules.clickHint')}</p>
      </div>
      <WeekGrid
        windows={windows}
        locale={locale}
        onAdd={(day, hour) => edit({ window: null, values: newWindow({ day, hour }) })}
        onEdit={editWindow}
      />
      {windows.length ? (
        <ul aria-label={t('schedules.list')} className="flex flex-col gap-2">
          {windows.map((w) => (
            <WindowRow
              key={w.ids.join()}
              window={w}
              categories={menu.data}
              locale={locale}
              onEdit={() => editWindow(w)}
              onRemove={async () => {
                await remove.mutateAsync(w).catch(() => undefined);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('schedules.empty')}</p>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={
          editing?.window
            ? t('schedules.editNamed', { name: editing.window.name })
            : t('schedules.add')
        }
        closeLabel={t('common:actions.close')}
        className="max-w-2xl"
      >
        {editing ? (
          <WindowForm
            storeId={storeId}
            replaces={editing.window?.ids ?? []}
            values={editing.values}
            categories={menu.data}
            onSaved={() => setOpen(false)}
            onSettled={() => void refresh()}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function WindowRow({
  window: w,
  categories,
  locale,
  onEdit,
  onRemove,
}: {
  window: MenuWindow;
  categories: readonly ProductCategory[];
  locale: Locale;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const timeRange = useTimeRange(locale);
  const days =
    w.days.length === 7
      ? t('schedules.everyDay')
      : w.days.map((d) => t(`days.${dayKey(d)}`)).join(', ');
  const holds = [
    ...categories.filter((c) => w.categoryIds.includes(c.id)).map((c) => c.name),
    ...w.products.map((p) => p.name),
  ];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background px-3 py-2 text-sm">
      <div className="min-w-0 flex-1 basis-60">
        <p className="break-words font-medium">{w.name}</p>
        <p className="text-muted-foreground">
          {timeRange(w)} · {days}
        </p>
        <p className="line-clamp-2 break-words text-muted-foreground">
          {holds.length
            ? holds.join(', ')
            : t(isWholeMenu(w) && w.isActive ? 'schedules.wholeMenu' : 'schedules.holdsNothing')}
        </p>
      </div>
      {w.isActive ? null : (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
          {t('schedules.off')}
        </span>
      )}
      <div className="flex gap-1">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('schedules.editNamed', { name: w.name })}
          onClick={onEdit}
        >
          {t('common:actions.edit')}
        </Button>
        <ConfirmDialog
          trigger={
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('schedules.deleteNamed', { name: w.name })}
            >
              {t('common:actions.delete')}
            </Button>
          }
          title={t('schedules.deleteTitle', { name: w.name })}
          description={t('schedules.deleteBody')}
          confirmLabel={t('common:actions.delete')}
          cancelLabel={t('common:actions.cancel')}
          destructive
          onConfirm={onRemove}
        />
      </div>
    </li>
  );
}
