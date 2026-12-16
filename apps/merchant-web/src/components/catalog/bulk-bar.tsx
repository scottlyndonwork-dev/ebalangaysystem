'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { BulkProductsInput } from '@ebalangay/shared';
import { Button, ConfirmDialog, Dialog, Label, Select } from '@ebalangay/ui-web';
import { useId, useState } from 'react';

type Simple = Exclude<BulkProductsInput['action'], 'move'>;
export type BulkChange = { action: Simple } | { action: 'move'; categoryId: string | null };

const NO_CATEGORY = 'none';
const ACTIONS = { live: ['activate', 'deactivate'], archived: ['restore'] } as const;

/** Always there, so the table doesn't jump when the first product is selected. */
export function BulkBar({
  count,
  archived,
  categories,
  busy,
  onChange,
}: {
  count: number;
  /** Looking at archived products, which can only come back or go for good. */
  archived: boolean;
  categories: readonly { value: string; label: string }[];
  busy: boolean;
  /** Never rejects; the table shows what went wrong. */
  onChange: (change: BulkChange) => Promise<void>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const off = busy || count === 0;
  return (
    <div
      role="group"
      aria-label={t('catalog.bulk.label')}
      className="flex min-h-14 flex-wrap items-center gap-2 rounded-lg border bg-surface px-3 py-2"
    >
      <p role="status" className="mr-auto text-sm text-muted-foreground">
        {count ? t('catalog.bulk.selected', { count }) : t('catalog.bulk.none')}
      </p>
      {ACTIONS[archived ? 'archived' : 'live'].map((action) => (
        <Button
          key={action}
          variant="outline"
          size="sm"
          disabled={off}
          onClick={() => void onChange({ action })}
        >
          {t(`catalog.bulk.${action}`)}
        </Button>
      ))}
      {archived ? null : (
        <>
          <MoveDialog count={count} categories={categories} disabled={off} onChange={onChange} />
          <ConfirmDialog
            trigger={
              <Button variant="outline" size="sm" disabled={off}>
                {t('catalog.bulk.archive')}
              </Button>
            }
            title={t('catalog.bulk.archiveTitle', { count })}
            description={t('catalog.bulk.archiveBody')}
            confirmLabel={t('catalog.bulk.archive')}
            cancelLabel={t('common:actions.cancel')}
            onConfirm={() => onChange({ action: 'archive' })}
          />
        </>
      )}
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" disabled={off} className="text-danger">
            {t('common:actions.delete')}
          </Button>
        }
        title={t('catalog.bulk.deleteTitle', { count })}
        description={t('catalog.bulk.deleteBody')}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        destructive
        onConfirm={() => onChange({ action: 'delete' })}
      />
    </div>
  );
}

function MoveDialog({
  count,
  categories,
  disabled,
  onChange,
}: {
  count: number;
  categories: readonly { value: string; label: string }[];
  disabled: boolean;
  onChange: (change: BulkChange) => Promise<void>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string>();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setTarget(undefined);
      }}
      trigger={
        <Button variant="outline" size="sm" disabled={disabled}>
          {t('catalog.bulk.move')}
        </Button>
      }
      title={t('catalog.bulk.moveTitle', { count })}
      closeLabel={t('common:actions.close')}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('catalog.products.category')}</Label>
        <Select
          id={id}
          value={target}
          onValueChange={setTarget}
          placeholder={t('catalog.bulk.choose')}
          options={[{ value: NO_CATEGORY, label: t('catalog.products.noCategory') }, ...categories]}
        />
      </div>
      <Button
        disabled={!target || disabled}
        onClick={() => {
          setOpen(false);
          void onChange({
            action: 'move',
            categoryId: target === NO_CATEGORY ? null : (target ?? null),
          });
        }}
      >
        {t('catalog.bulk.moveConfirm')}
      </Button>
    </Dialog>
  );
}
