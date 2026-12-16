'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, Dialog, Label } from '@ebalangay/ui-web';
import { useEffect, useId, useState } from 'react';
import Cropper from 'react-easy-crop';
import { FormError } from '@/components/code-form';
import { type CropArea, cropPhoto } from '@/lib/crop-photo';

const MAX_ZOOM = 4;

/** Chooses the part of one photo to use. Mounted per file, so each starts afresh. */
export function CropDialog({
  file,
  onCropped,
  onClose,
}: {
  file: File;
  /** onClose follows by itself. */
  onCropped: (photo: Blob) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const zoomId = useId();
  const [url, setUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [whole, setWhole] = useState(false);
  const [ratio, setRatio] = useState(1);
  const [area, setArea] = useState<CropArea | null>(null);
  const [state, setState] = useState<'choosing' | 'working' | 'failed'>('choosing');

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const shape = (next: boolean) => {
    setWhole(next);
    setZoom(1);
    setCrop({ x: 0, y: 0 });
  };
  const use = async () => {
    if (!url || !area) return;
    setState('working');
    try {
      onCropped(await cropPhoto(url, area));
      onClose();
    } catch {
      setState('failed');
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('catalog.photos.cropTitle')}
      description={t('catalog.photos.cropHint')}
      closeLabel={t('common:actions.close')}
    >
      <div className="relative h-72 overflow-hidden rounded-md bg-muted sm:h-80">
        {url ? (
          <Cropper
            image={url}
            crop={crop}
            zoom={zoom}
            maxZoom={MAX_ZOOM}
            aspect={whole ? ratio : 1}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, pixels) => setArea(pixels)}
            onMediaLoaded={(m) => setRatio(m.naturalWidth / m.naturalHeight)}
            mediaProps={{ alt: '', onError: () => setState('failed') }}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex gap-2" role="group" aria-label={t('catalog.photos.shape')}>
          {[false, true].map((w) => (
            <Button
              key={String(w)}
              size="sm"
              variant={whole === w ? 'secondary' : 'outline'}
              aria-pressed={whole === w}
              onClick={() => shape(w)}
            >
              {t(w ? 'catalog.photos.whole' : 'catalog.photos.square')}
            </Button>
          ))}
        </div>
        <div className="flex flex-1 items-center gap-2">
          <Label htmlFor={zoomId}>{t('catalog.photos.zoom')}</Label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="min-w-24 flex-1 accent-[var(--primary)]"
          />
        </div>
      </div>
      <FormError>{state === 'failed' ? t('catalog.photos.unreadable') : null}</FormError>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {t('common:actions.cancel')}
        </Button>
        <Button disabled={!area || state !== 'choosing'} onClick={() => void use()}>
          {t('catalog.photos.use')}
        </Button>
      </div>
    </Dialog>
  );
}
