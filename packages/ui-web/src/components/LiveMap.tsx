/// <reference types="google.maps" />
'use client';
import type { LatLng } from '@ebalangay/shared';
import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps } from '../lib/google-maps.js';
import { cn } from '../lib/utils.js';

export interface LiveMapPoint {
  /** Stable id: a point that moves keeps its marker. */
  id: string;
  position: LatLng;
  /** Shown on hover and read by screen readers. */
  label: string;
  /** One letter on the marker, e.g. S for the store. */
  glyph: string;
}

export interface LiveMapProps {
  apiKey: string;
  points: readonly LiveMapPoint[];
  label: string;
  /** The key is wrong or the map could not load: show something else instead. */
  onFailed: () => void;
  className?: string;
}

/**
 * Read-only map with a few labelled pins, e.g. store, drop-off and rider. Fits all pins once,
 * then lets pins move without jumping the view around.
 */
export function LiveMap({ apiKey, points, label, onFailed, className }: LiveMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const markers = useRef(new Map<string, google.maps.Marker>());
  const fitted = useRef(0);
  const failed = useRef(onFailed);
  useEffect(() => {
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
      await google.maps.importLibrary('marker');
      if (!active || !box.current) return;
      setMap(
        new Map(box.current, {
          zoom: 15,
          center: { lat: 0, lng: 0 },
          streetViewControl: false,
          mapTypeControl: false,
          gestureHandling: 'cooperative',
        }),
      );
    };
    start().catch(fail);
    const all = markers.current;
    return () => {
      active = false;
      for (const m of all.values()) m.setMap(null);
      all.clear();
      if (window.gm_authFailure === fail) delete window.gm_authFailure;
    };
  }, [apiKey]);

  useEffect(() => {
    if (!map) return;
    const ids = new Set(points.map((p) => p.id));
    for (const [id, m] of markers.current) {
      if (!ids.has(id)) {
        m.setMap(null);
        markers.current.delete(id);
      }
    }
    for (const p of points) {
      const existing = markers.current.get(p.id);
      if (existing) existing.setPosition(p.position);
      else {
        markers.current.set(
          p.id,
          new google.maps.Marker({ map, position: p.position, title: p.label, label: p.glyph }),
        );
      }
    }
    // Refit only when a pin is added, not every time the rider moves.
    if (points.length && points.length !== fitted.current) {
      fitted.current = points.length;
      if (points.length === 1 && points[0]) map.setCenter(points[0].position);
      else {
        const bounds = new google.maps.LatLngBounds();
        for (const p of points) bounds.extend(p.position);
        map.fitBounds(bounds, 48);
      }
    }
  }, [map, points]);

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      className={cn('h-56 w-full overflow-hidden rounded-lg border bg-muted', className)}
    />
  );
}
