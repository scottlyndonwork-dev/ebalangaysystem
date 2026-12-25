'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { AdOptions } from '@ebalangay/shared';
import { Button, Checkbox, geoJsonRing, Input, Label, ZoneMap } from '@ebalangay/ui-web';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addBarangay, areaBarangays, toggle } from '@/lib/ads';

const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

/**
 * Areas on a map (when there is a Maps key) and as a list of boxes that does the same, then
 * barangays in those areas by name.
 */
export function AdAreas({
  options,
  zoneIds,
  barangays,
  onChange,
}: {
  options: AdOptions;
  zoneIds: string[];
  barangays: string[];
  onChange: (patch: { zoneIds?: string[]; barangays?: string[] }) => void;
}) {
  const { t } = useTranslation('merchant');
  const k = 'promotions.ads.form';
  const [mapFailed, setMapFailed] = useState(false);
  const [typed, setTyped] = useState('');
  const zones = useMemo(
    () =>
      options.zones.map((z) => ({
        id: z.id,
        label: `${z.name}, ${z.city}`,
        ring: geoJsonRing(z.boundary),
      })),
    [options.zones],
  );
  const known = areaBarangays(options, zoneIds);
  // Typed names stay listed even when no address there is known yet.
  const listed = [...known, ...barangays.filter((b) => !known.includes(b))];
  const add = () => {
    onChange({ barangays: addBarangay(barangays, typed) });
    setTyped('');
  };

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t(`${k}.areas`)}</legend>
        <p className="text-xs text-muted-foreground">{t(`${k}.areasHint`)}</p>
        {MAPS_KEY && !mapFailed && zones.some((z) => z.ring.length > 2) ? (
          <ZoneMap
            apiKey={MAPS_KEY}
            zones={zones}
            selected={zoneIds}
            onToggle={(id) => onChange({ zoneIds: toggle(zoneIds, id) })}
            label={t(`${k}.map`)}
            onFailed={() => setMapFailed(true)}
          />
        ) : null}
        {zones.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {zones.map((z) => (
              <li key={z.id} className="flex items-center gap-2">
                <Checkbox
                  id={`ad-zone-${z.id}`}
                  checked={zoneIds.includes(z.id)}
                  onCheckedChange={() => onChange({ zoneIds: toggle(zoneIds, z.id) })}
                />
                <Label htmlFor={`ad-zone-${z.id}`} className="font-normal">
                  {z.label}
                  {z.id === options.ownZoneId ? (
                    <span className="text-muted-foreground"> ({t(`${k}.ownArea`)})</span>
                  ) : null}
                </Label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.noAreas`)}</p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t(`${k}.barangays`)}</legend>
        <p className="text-xs text-muted-foreground">{t(`${k}.barangaysHint`)}</p>
        {listed.length ? (
          <ul className="grid gap-2 sm:grid-cols-3">
            {listed.map((b) => {
              const id = `ad-barangay-${b.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
              return (
                <li key={b} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={barangays.includes(b)}
                    onCheckedChange={() => onChange({ barangays: toggle(barangays, b) })}
                  />
                  <Label htmlFor={id} className="font-normal">
                    {b}
                  </Label>
                  {known.includes(b) ? null : (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-6"
                      aria-label={t(`${k}.remove`, { name: b })}
                      onClick={() => onChange({ barangays: barangays.filter((x) => x !== b) })}
                    >
                      <X className="size-3.5" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t(`${k}.noBarangays`)}</p>
        )}
        <div className="flex max-w-sm items-end gap-2">
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="ad-barangay-new">{t(`${k}.addBarangay`)}</Label>
            <Input
              id="ad-barangay-new"
              value={typed}
              maxLength={80}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
            />
          </div>
          <Button variant="outline" disabled={!typed.trim()} onClick={add}>
            {t(`${k}.add`)}
          </Button>
        </div>
      </fieldset>
    </div>
  );
}
