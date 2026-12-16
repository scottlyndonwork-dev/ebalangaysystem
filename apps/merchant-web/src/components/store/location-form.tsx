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
import { Label, MapPinPicker } from '@ebalangay/ui-web';
import { useState } from 'react';
import { SaveRow } from '@/components/save-row';
import { useSave } from '@/lib/use-save';

/** The slider stops here unless the store already delivers further. */
const SLIDER_MAX_M = 15_000;

/** Map pin and delivery distance. */
export function LocationForm({
  store,
  submitLabel,
  onSaved,
}: {
  store: MerchantProfile;
  submitLabel: string;
  onSaved: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const saving = useSave();
  const [pin, setPin] = useState<LatLng | null>(
    isStoreLocationSet(store.location) ? store.location : null,
  );
  const [radiusM, setRadiusM] = useState(store.deliveryRadiusM);

  const save = () => {
    if (!pin) return saving.fail(t('apply.location.required'));
    void saving.save(
      () => api.merchants.update(store.id, { location: pin, deliveryRadiusM: radiusM }),
      onSaved,
    );
  };

  return (
    <div className="flex flex-col">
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
      <SaveRow state={saving} label={submitLabel} onClick={save} />
    </div>
  );
}
