'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { MAX_IMAGE_BYTES, MAX_STORY_VIDEO_BYTES, type Story } from '@ebalangay/shared';
import { Button, Textarea, uploadToPresignedUrl } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { ProductPicker } from '@/components/product-picker';
import { STORY_ACCEPT, storyFileKind } from '@/lib/stories';
import { useErrorText } from '@/lib/use-error-text';
import { Field } from './fields';

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

interface Uploaded {
  kind: 'image' | 'video';
  fileKey: string;
  /** Local preview; revoked when replaced or closed. */
  preview: string;
}

/** Uploads one photo or video, then posts it with a caption and an optional item. */
export function StoryEditor({
  storeId,
  onClose,
  onPosted,
}: {
  storeId: string;
  onClose: () => void;
  onPosted: (story: Story) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const k = 'promotions.stories.form';
  const input = useRef<HTMLInputElement>(null);
  const [media, setMedia] = useState<Uploaded | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    const url = media?.preview;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [media?.preview]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    const checked = storyFileKind(file);
    if ('problem' in checked) {
      setProblem(
        checked.problem === 'type'
          ? t(`${k}.errors.type`)
          : t(`${k}.errors.tooLarge`, { size: megabytes(checked.maxBytes ?? 0) }),
      );
      return;
    }
    setProgress(0);
    try {
      let fileKey: string;
      if (checked.kind === 'image') {
        fileKey = (await api.stories.uploadPhoto(storeId, file)).fileKey;
      } else {
        const presigned = await api.stories.videoUploadUrl(storeId, {
          contentType: 'video/mp4',
          sizeBytes: file.size,
        });
        await uploadToPresignedUrl(file, presigned, setProgress);
        fileKey = presigned.fileKey;
      }
      setMedia({ kind: checked.kind, fileKey, preview: URL.createObjectURL(file) });
    } catch {
      setProblem(t(`${k}.errors.failed`));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  }

  const post = useMutation({
    mutationFn: () => {
      if (!media) throw new Error('no-file');
      const text = caption.trim();
      return api.stories.create(storeId, {
        mediaType: media.kind,
        mediaFileKey: media.fileKey,
        ...(text ? { caption: text } : {}),
        ...(products[0] ? { productId: products[0].id } : {}),
      });
    },
    onSuccess: onPosted,
  });
  const error =
    problem ??
    (post.error
      ? post.error.message === 'no-file'
        ? t(`${k}.errors.noFile`)
        : errorText(post.error)
      : null);
  const uploading = progress !== null;

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(`${k}.title`)}
      submitLabel={t(`${k}.post`)}
      busy={post.isPending || uploading}
      error={error}
      onSubmit={() => post.mutate()}
    >
      <Field
        id="story-file"
        label={t(`${k}.file`)}
        hint={t(`${k}.fileHint`, {
          photo: megabytes(MAX_IMAGE_BYTES),
          video: megabytes(MAX_STORY_VIDEO_BYTES),
        })}
      >
        <div className="flex flex-col gap-2">
          {media ? (
            media.kind === 'image' ? (
              <img
                src={media.preview}
                alt={t('promotions.stories.photoAlt')}
                className="aspect-[9/16] w-32 rounded-md border bg-muted object-cover"
              />
            ) : (
              <video
                src={media.preview}
                aria-label={t('promotions.stories.videoLabel')}
                className="aspect-[9/16] w-32 rounded-md border bg-muted object-cover"
                muted
                controls
              />
            )
          ) : null}
          <input
            ref={input}
            id="story-file"
            type="file"
            accept={STORY_ACCEPT}
            className="sr-only"
            aria-describedby="story-file-hint"
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={uploading || post.isPending}
            onClick={() => input.current?.click()}
          >
            <Upload />
            {uploading
              ? t(`${k}.uploading`, { percent: progress })
              : t(media ? `${k}.change` : `${k}.choose`)}
          </Button>
        </div>
      </Field>
      <Field id="story-caption" label={t(`${k}.caption`)} hint={t(`${k}.captionHint`)}>
        <Textarea
          id="story-caption"
          value={caption}
          maxLength={200}
          rows={2}
          aria-describedby="story-caption-hint"
          onChange={(e) => setCaption(e.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-1">
        <ProductPicker
          storeId={storeId}
          label={t(`${k}.product`)}
          value={products}
          onChange={(v) => setProducts(v.slice(-1))}
        />
        <p className="text-xs text-muted-foreground">{t(`${k}.productHint`)}</p>
      </div>
    </ActionDialog>
  );
}
