/// <reference types="google.maps" />
'use client';
import type { LatLng } from '@ebalangay/shared';
import { LocateFixed } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../lib/utils.js';
import { Button, Input, Label } from './primitives.js';

declare global {
  interface Window {
    __ebMapsReady?: () => void;
    /** Google calls this when the key is wrong, restricted or out of quota. */
    gm_authFailure?: () => void;
  }
}

let loading: Promise<void> | null = null;

function loadGoogleMaps(apiKey: string): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    window.__ebMapsReady = resolve;
    const script = document.createElement('script');
    const query = new URLSearchParams({
      key: apiKey,
      v: 'quarterly',
      loading: 'async',
      callback: '__ebMapsReady',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query.toString()}`;
    script.async = true;
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error('Google Maps did not load'));
    };
    document.head.append(script);
  });
  return loading;
}

/** About 10 cm; more digits are noise. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;

function parseCoordinate(text: string, limit: number): number | null {
  const n = Number(text.trim());
  return text.trim() && Number.isFinite(n) && Math.abs(n) <= limit ? round(n) : null;
}

export interface MapPinPickerLabels {
  map: string;
  useMyLocation: string;
  locationDenied: string;
  /** Shown with the coordinate fields when the map can't be used. */
  noMap: string;
  latitude: string;
  longitude: string;
}

export interface MapPinPickerProps {
  /** Without a key, people type the coordinates instead. */
  apiKey: string | undefined;
  value: LatLng | null;
  onChange: (value: LatLng | null) => void;
  /** Where the map opens while there is no pin. */
  center: LatLng;
  /** Draws the delivery area around the pin. */
  radiusM?: number;
  labels: MapPinPickerLabels;
  className?: string;
}

/** One draggable pin on Google Maps; tap the map or use the device's location to place it. */
export function MapPinPicker({
  apiKey,
  value,
  onChange,
  center,
  radiusM,
  labels,
  className,
}: MapPinPickerProps) {
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [denied, setDenied] = useState(false);

  const locate = () => {
    setDenied(false);
    if (!('geolocation' in navigator)) return setDenied(true);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        onChange({ lat: round(coords.latitude), lng: round(coords.longitude) });
      },
      () => {
        setLocating(false);
        setDenied(true);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {apiKey && !failed ? (
        <GoogleMap
          apiKey={apiKey}
          value={value}
          onChange={onChange}
          center={center}
          radiusM={radiusM}
          label={labels.map}
          onFailed={() => setFailed(true)}
        />
      ) : (
        <CoordinateFields value={value} onChange={onChange} labels={labels} />
      )}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={locating}
        onClick={locate}
      >
        <LocateFixed aria-hidden /> {labels.useMyLocation}
      </Button>
      {denied ? (
        <p role="alert" className="text-sm text-danger">
          {labels.locationDenied}
        </p>
      ) : null}
    </div>
  );
}

function GoogleMap({
  apiKey,
  value,
  onChange,
  center,
  radiusM,
  label,
  onFailed,
}: Pick<MapPinPickerProps, 'value' | 'onChange' | 'center' | 'radiusM'> & {
  apiKey: string;
  label: string;
  onFailed: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const marker = useRef<google.maps.Marker | null>(null);
  const circle = useRef<google.maps.Circle | null>(null);
  // The map is created once; its listeners always call the newest props.
  const latest = useRef({ onChange, onFailed, start: value ?? center });
  useEffect(() => {
    latest.current = { ...latest.current, onChange, onFailed };
  });

  useEffect(() => {
    let active = true;
    const fail = () => {
      if (active) latest.current.onFailed();
    };
    window.gm_authFailure = fail;
    const start = async () => {
      await loadGoogleMaps(apiKey);
      const [{ Map, Circle }, { Marker }] = await Promise.all([
        google.maps.importLibrary('maps') as Promise<google.maps.MapsLibrary>,
        google.maps.importLibrary('marker') as Promise<google.maps.MarkerLibrary>,
      ]);
      if (!active || !box.current) return;
      const created = new Map(box.current, {
        center: latest.current.start,
        zoom: 15,
        streetViewControl: false,
        mapTypeControl: true,
        gestureHandling: 'cooperative',
      });
      const pick = (p: google.maps.LatLng | null) => {
        if (p) latest.current.onChange({ lat: round(p.lat()), lng: round(p.lng()) });
      };
      marker.current = new Marker({ draggable: true });
      circle.current = new Circle({
        clickable: false,
        strokeWeight: 1,
        strokeColor: '#1D9E75',
        fillColor: '#1D9E75',
        fillOpacity: 0.12,
      });
      created.addListener('click', (e: google.maps.MapMouseEvent) => pick(e.latLng));
      marker.current.addListener('dragend', (e: google.maps.MapMouseEvent) => pick(e.latLng));
      setMap(created);
    };
    start().catch(fail);
    return () => {
      active = false;
      marker.current?.setMap(null);
      circle.current?.setMap(null);
      if (window.gm_authFailure === fail) delete window.gm_authFailure;
    };
  }, [apiKey]);

  const lat = value?.lat;
  const lng = value?.lng;
  useEffect(() => {
    if (!map) return;
    const at = lat === undefined || lng === undefined ? null : { lat, lng };
    marker.current?.setPosition(at);
    marker.current?.setMap(at ? map : null);
    if (at && !map.getBounds()?.contains(at)) map.panTo(at);
  }, [map, lat, lng]);
  useEffect(() => {
    if (!map) return;
    const at = lat === undefined || lng === undefined ? null : { lat, lng };
    circle.current?.setOptions({ center: at, radius: radiusM ?? 0 });
    circle.current?.setMap(at && radiusM ? map : null);
  }, [map, lat, lng, radiusM]);

  return (
    <div
      ref={box}
      role="application"
      aria-label={label}
      className="h-80 w-full overflow-hidden rounded-lg border bg-muted"
    />
  );
}

function CoordinateFields({
  value,
  onChange,
  labels,
}: Pick<MapPinPickerProps, 'value' | 'onChange' | 'labels'>) {
  const id = useId();
  const [text, setText] = useState({
    lat: value ? String(value.lat) : '',
    lng: value ? String(value.lng) : '',
  });
  const [last, setLast] = useState(value);
  if (value !== last) {
    // Changed from outside (device location): show it. Typing keeps its own text.
    setLast(value);
    if (value) setText({ lat: String(value.lat), lng: String(value.lng) });
  }
  const type = (next: typeof text) => {
    setText(next);
    const lat = parseCoordinate(next.lat, 90);
    const lng = parseCoordinate(next.lng, 180);
    const parsed = lat === null || lng === null ? null : { lat, lng };
    setLast(parsed);
    onChange(parsed);
  };
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
      <p className="text-sm text-muted-foreground">{labels.noMap}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['lat', 'lng'] as const).map((k) => (
          <div key={k} className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${k}`}>{k === 'lat' ? labels.latitude : labels.longitude}</Label>
            <Input
              id={`${id}-${k}`}
              inputMode="text"
              autoComplete="off"
              value={text[k]}
              onChange={(e) => type({ ...text, [k]: e.target.value })}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
