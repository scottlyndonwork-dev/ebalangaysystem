'use client';
import { closestCenter } from '@dnd-kit/core';
import { rectSortingStrategy } from '@dnd-kit/sortable';
import { useTranslation } from '@ebalangay/i18n/react';
import { imageContentTypeSchema, MAX_PRODUCT_IMAGES } from '@ebalangay/shared';
import { Button, ConfirmDialog } from '@ebalangay/ui-web';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { FormError } from '@/components/code-form';
import { useErrorText } from '@/lib/use-error-text';
import { CropDialog } from './crop-dialog';
import { SortableArea, SortableItem } from './sortable';
import type { Photos } from './use-photos';

const TYPES: readonly string[] = imageContentTypeSchema.options;

export function ProductPhotos({ photos }: { photos: Photos }) {
  const { t } = useTranslation(['merchant', 'common']);
  const errorText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  /** Chosen files still to be cropped, one after the other. */
  const [queue, setQueue] = useState<readonly File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const { items, busy } = photos;
  const room = MAX_PRODUCT_IMAGES - items.length;
  const named = items.map((p, i) => ({
    ...p,
    name: t('catalog.photos.photo', { number: i + 1 }),
  }));

  const choose = (files: readonly File[]) => {
    const good = files.filter((f) => TYPES.includes(f.type));
    setProblem(
      good.length < files.length
        ? t('catalog.photos.wrongType')
        : good.length > room
          ? t('catalog.photos.tooMany', { max: MAX_PRODUCT_IMAGES })
          : null,
    );
    setQueue(good.slice(0, room));
  };
  const [next] = queue;
  return (
    <div className="flex flex-col gap-3">
      <FormError>{problem ?? (photos.error ? errorText(photos.error) : null)}</FormError>
      {named.length ? (
        <SortableArea
          items={named}
          disabled={busy}
          strategy={rectSortingStrategy}
          collisionDetection={closestCenter}
          onMove={(id, overId) => {
            if (id !== overId) photos.move(id, overId);
          }}
        >
          <ul aria-label={t('catalog.photos.title')} className="flex flex-wrap gap-3">
            {named.map((p, i) => (
              <SortableItem
                key={p.id}
                id={p.id}
                name={p.name}
                disabled={busy || named.length < 2}
                className="flex w-32 flex-wrap items-center justify-between rounded-md border bg-background"
                handleClassName="order-1"
              >
                {/* On the CDN, whose host differs per environment: no next/image. */}
                <img
                  src={p.url}
                  alt={p.name}
                  className="h-32 w-full rounded-t-md bg-muted object-cover"
                />
                <span className="order-2 truncate text-xs font-medium">
                  {i === 0 ? t('catalog.photos.main') : null}
                </span>
                <ConfirmDialog
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      className="order-3 size-9"
                      aria-label={t('catalog.photos.removeNamed', { name: p.name })}
                    >
                      <Trash2 />
                    </Button>
                  }
                  title={t('catalog.photos.removeTitle')}
                  description={p.name}
                  confirmLabel={t('common:actions.delete')}
                  cancelLabel={t('common:actions.cancel')}
                  destructive
                  onConfirm={() => photos.remove(p.id)}
                />
              </SortableItem>
            ))}
          </ul>
        </SortableArea>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={room <= 0}
          onClick={() => {
            setProblem(null);
            input.current?.click();
          }}
        >
          <ImagePlus /> {t('catalog.photos.add')}
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={TYPES.join(',')}
          data-testid="photo-files"
          onChange={(e) => {
            choose([...(e.target.files ?? [])]);
            // So the same file can be chosen again.
            e.target.value = '';
          }}
        />
        <span role="status" className="text-sm text-muted-foreground">
          {busy
            ? t('catalog.photos.saving')
            : t('catalog.photos.count', { number: items.length, max: MAX_PRODUCT_IMAGES })}
        </span>
      </div>
      {next ? (
        <CropDialog
          key={queue.length}
          file={next}
          onCropped={photos.add}
          onClose={() => setQueue((q) => q.slice(1))}
        />
      ) : null}
    </div>
  );
}
