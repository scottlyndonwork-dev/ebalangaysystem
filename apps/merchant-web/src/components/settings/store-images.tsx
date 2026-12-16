'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { imageContentTypeSchema, MAX_IMAGE_BYTES, type MerchantProfile } from '@ebalangay/shared';
import { Button, cn, ConfirmDialog, FileUpload } from '@ebalangay/ui-web';
import { useId } from 'react';
import { FormError } from '@/components/code-form';
import { useSave } from '@/lib/use-save';
import { useStoreSaved } from '@/lib/use-store-saved';

const ACCEPT = imageContentTypeSchema.options.join(',');
type Purpose = 'logo' | 'cover';
const change = (purpose: Purpose, fileKey: string | null) =>
  purpose === 'logo' ? { logoFileKey: fileKey } : { coverFileKey: fileKey };

export function StoreImages({ store }: { store: MerchantProfile }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <ImageSlot storeId={store.id} purpose="logo" url={store.logoUrl} />
      <ImageSlot storeId={store.id} purpose="cover" url={store.coverUrl} />
    </div>
  );
}

function ImageSlot({
  storeId,
  purpose,
  url,
}: {
  storeId: string;
  purpose: Purpose;
  url: string | null;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const id = useId();
  const onSaved = useStoreSaved(storeId);
  const removing = useSave();
  const name = t(`settings.images.${purpose}`);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-sm font-medium">
        {name}
      </h3>
      {url ? (
        <div className="flex items-end gap-3">
          {/* Already small and on the CDN, whose host differs per environment: no next/image. */}
          <img
            src={url}
            alt={name}
            className={cn(
              'h-24 rounded-md border bg-muted object-cover',
              purpose === 'logo' ? 'w-24' : 'w-48',
            )}
          />
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm" disabled={removing.status === 'saving'}>
                {t('settings.images.remove')}
              </Button>
            }
            title={t('settings.images.removeTitle')}
            description={name}
            confirmLabel={t('settings.images.remove')}
            cancelLabel={t('common:actions.cancel')}
            destructive
            onConfirm={() =>
              removing.save(() => api.merchants.update(storeId, change(purpose, null)), onSaved)
            }
          />
        </div>
      ) : null}
      <FormError>{removing.error}</FormError>
      <FileUpload
        accept={ACCEPT}
        maxSizeBytes={MAX_IMAGE_BYTES}
        presign={(file) =>
          api.merchants.imageUploadUrl(storeId, {
            purpose,
            contentType: imageContentTypeSchema.parse(file.type),
            sizeBytes: file.size,
          })
        }
        onUploaded={async ({ fileKey }) => {
          await api.merchants.update(storeId, change(purpose, fileKey));
          onSaved();
        }}
        labels={{
          prompt: t('apply.documents.drop'),
          browse: t('apply.documents.browse'),
          uploading: t('apply.documents.uploading'),
          tooLarge: (size) => t('apply.documents.tooLarge', { size }),
          wrongType: t('settings.images.wrongType'),
          failed: t('apply.documents.failed'),
        }}
      />
    </section>
  );
}
