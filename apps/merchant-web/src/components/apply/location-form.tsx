'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  isStoreLocationSet,
  type LatLng,
  type MerchantProfile,
  MIN_DELIVERY_RADIUS_M,
  UNSET_STORE_LOCATION,
} from '@ebalangay/shared';
import { Button, Label, MapPinPicker } from '@ebalangay/ui-web';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { applyPath } from '@/lib/apply';
import { useErrorText } from '@/lib/use-error-text';
import { useGoTo } from '@/lib/use-go-to';
import { StepIntro } from './step-parts';

/** The slider stops here unless the store already delivers further. */
const SLIDER_MAX_M = 15_000;

export function LocationForm({ store }: { store: MerchantProfile }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const goTo = useGoTo();
  const errorText = useErrorText();
  const [pin, setPin] = useState<LatLng | null>(
    isStoreLocationSet(store.location) ? store.location : null,
  );
  const [radiusM, setRadiusM] = useState(store.deliveryRadiusM);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setError(null);
    if (!pin) return setError(t('apply.location.required'));
    setSaving(true);
    try {
      await api.merchants.update(store.id, { location: pin, deliveryRadiusM: radiusM });
      goTo(applyPath(store.id, 'hours'));
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col">
      <StepIntro title={t('apply.steps.location')} hint={t('apply.location.hint')} />
      <MapPinPicker
        apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}
        value={pin}
        onChange={setPin}
        center={UNSET_STORE_LOCATION}
        radiusM={radiusM}
        labels={{
          map: t('apply.location.map'),
          useMyLocation: t('apply.location.useMyLocation'),
          locationDenied: t('apply.location.denied'),
          noMap: t('apply.location.noMap'),
          latitude: t('apply.location.latitude'),
          longitude: t('apply.location.longitude'),
        }}
      />
      <div className="mt-5 flex flex-col gap-2">
        <Label htmlFor="delivery-radius">{t('apply.location.radius')}</Label>
        <input
          id="delivery-radius"
          type="range"
          min={MIN_DELIVERY_RADIUS_M}
          max={Math.max(SLIDER_MAX_M, store.deliveryRadiusM)}
          step={500}
          value={radiusM}
          aria-valuetext={t('apply.location.radiusValue', { km: radiusM / 1000 })}
          onChange={(e) => setRadiusM(Number(e.target.value))}
          className="w-full max-w-md accent-[var(--primary)]"
        />
        <p aria-hidden className="text-sm text-muted-foreground">
          {t('apply.location.radiusValue', { km: radiusM / 1000 })}
        </p>
      </div>
      <div className="mt-6 flex flex-col gap-4">
        <FormError>{error}</FormError>
        <Button className="self-start" disabled={saving} onClick={() => void save()}>
          {t('apply.saveContinue')}
        </Button>
      </div>
    </div>
  );
}
