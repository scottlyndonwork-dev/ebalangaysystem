'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { MAX_ATTACHED_PHOTOS, type UploadedPhoto } from '@ebalangay/shared';
import { Button } from '@ebalangay/ui-web';
import { ImagePlus, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { photoProblem, SUPPORT_PHOTO_ACCEPT } from '@/lib/support';

/** Photos uploaded one by one as they are picked; the parent sends their file keys. */
export function PhotoPicker({
  photos,
  onChange,
  disabled,
}: {
  photos: readonly UploadedPhoto[];
  onChange: (photos: UploadedPhoto[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function add(files: FileList | null) {
    const room = MAX_ATTACHED_PHOTOS - photos.length;
    const picked = [...(files ?? [])].slice(0, room);
    if (!picked.length) return;
    setFailed(false);
    setUploading(true);
    const added: UploadedPhoto[] = [];
    try {
      for (const file of picked) {
        if (photoProblem(file)) {
          setFailed(true);
          continue;
        }
        added.push(await api.support.uploadAttachment(file));
      }
    } catch {
      setFailed(true);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
      if (added.length) onChange([...photos, ...added]);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {photos.length ? (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <li key={p.fileKey} className="relative">
              {/* A signed link that expires: no next/image. */}
              <img src={p.url} alt="" className="size-20 rounded-md border object-cover" />
              <button
                type="button"
                className="absolute -right-2 -top-2 rounded-full border bg-background p-0.5"
                aria-label={t('support.form.removePhoto', { n: i + 1 })}
                disabled={disabled}
                onClick={() => onChange(photos.filter((x) => x.fileKey !== p.fileKey))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept={SUPPORT_PHOTO_ACCEPT}
          multiple
          hidden
          onChange={(e) => void add(e.target.files)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={hintId}
          disabled={disabled || uploading || photos.length >= MAX_ATTACHED_PHOTOS}
          onClick={() => input.current?.click()}
        >
          <ImagePlus className="size-4" aria-hidden />
          {uploading ? t('support.form.uploading') : t('support.form.addPhoto')}
        </Button>
        <span id={hintId} className="text-xs text-muted-foreground">
          {t('support.form.photoLimit', { max: MAX_ATTACHED_PHOTOS })}
        </span>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {t('support.form.photoFailed')}
        </p>
      ) : null}
    </div>
  );
}
