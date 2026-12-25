/// <reference types="google.maps" />
'use client';
import type { LatLng } from '@ebalangay/shared';
import { palette } from '@ebalangay/shared/design';
import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps } from '../lib/google-maps.js';
import { cn } from '../lib/utils.js';

/** Outer ring of a GeoJSON Polygon (or the first polygon of a MultiPolygon); [] otherwise. */
export function geoJsonRing(geo: unknown): LatLng[] {
  if (!geo || typeof geo !== 'object') return [];
  const { type, coordinates } = geo as { type?: unknown; coordinates?: unknown };
  const rings =
    type === 'Polygon'
      ? coordinates
      : type === 'MultiPolygon'
        ? (coordinates as unknown[])?.[0]
        : null;
  const ring = Array.isArray(rings) ? rings[0] : null;
  if (!Array.isArray(ring)) return [];
  const out: LatLng[] = [];
  for (const p of ring) {
    if (!Array.isArray(p)) return [];
    const [lng, lat] = p as unknown[];
    if (typeof lat !== 'number' || typeof lng !== 'number') return [];
    out.push({ lat, lng });
  }
  return out;
}

export interface ZoneMapZone {
  id: string;
  /** Shown on hover. */
  label: string;
  ring: readonly LatLng[];
}

export interface ZoneMapProps {
  apiKey: string;
  zones: readonly ZoneMapZone[];
  selected: readonly string[];
  /** A tap on an area; omit for a read-only map. */
  onToggle?: (id: string) => void;
  /** What the map shows; pair it with a list that does the same, for keyboards and screen readers. */
  label: string;
  /** The key is wrong or the map could not load: show something else instead. */
  onFailed: () => void;
  className?: string;
}

const style = (on: boolean): google.maps.PolygonOptions => ({
  strokeColor: on ? palette.brand[800] : palette.brand[500],
  strokeWeight: on ? 2.5 : 1.5,
  fillColor: palette.brand[500],
  fillOpacity: on ? 0.35 : 0.06,
});

/** Areas drawn on a map; tapping one selects or clears it. Fits all areas once. */
export function ZoneMap({
  apiKey,
  zones,
  selected,
  onToggle,
  label,
  onFailed,
  className,
}: ZoneMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const shapes = useRef(new Map<string, google.maps.Polygon>());
  const toggle = useRef(onToggle);
  const failed = useRef(onFailed);
  useEffect(() => {
    toggle.current = onToggle;
    failed.current = onFailed;
  });

  useEffect(() => {
    let active = true;
    const fail = () => {
      if (active) failed.current();
    };
    window.gm_authFailure = fail;
    const start = async () => {
      await loadGoogleMaps(apiKey);
      const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
      if (!active || !box.current) return;
      setMap(
        new Map(box.current, {
          zoom: 12,
          center: { lat: 0, lng: 0 },
          streetViewControl: false,
          mapTypeControl: false,
          gestureHandling: 'cooperative',
        }),
      );
    };
    start().catch(fail);
    const all = shapes.current;
    return () => {
      active = false;
      for (const s of all.values()) s.setMap(null);
      all.clear();
      if (window.gm_authFailure === fail) delete window.gm_authFailure;
    };
  }, [apiKey]);

  // Draw the areas once per set of zones, then fit them all in view.
  useEffect(() => {
    if (!map) return;
    for (const s of shapes.current.values()) s.setMap(null);
    shapes.current.clear();
    const bounds = new google.maps.LatLngBounds();
    for (const z of zones) {
      if (z.ring.length < 3) continue;
      const shape = new google.maps.Polygon({
        map,
        paths: z.ring.map((p) => ({ lat: p.lat, lng: p.lng })),
        clickable: true,
        ...style(false),
      });
      shape.addListener('click', () => toggle.current?.(z.id));
      shapes.current.set(z.id, shape);
      for (const p of z.ring) bounds.extend(p);
    }
    if (!bounds.isEmpty()) map.fitBounds(bounds, 24);
  }, [map, zones]);

  useEffect(() => {
    const on = new Set(selected);
    for (const [id, s] of shapes.current) s.setOptions(style(on.has(id)));
  }, [map, zones, selected]);

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      className={cn('h-72 w-full overflow-hidden rounded-lg border bg-muted', className)}
    />
  );
}
