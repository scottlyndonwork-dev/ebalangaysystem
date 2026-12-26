'use client';

import { BUTUAN_BARANGAYS, OUTSIDE_BUTUAN } from '@ebalangay/shared';
import { useId, useMemo, useState } from 'react';
import { FieldError } from '../field-error';

const SORTED = [...BUTUAN_BARANGAYS].sort((a, b) => a.name.localeCompare(b.name, 'en'));
/** "Santo Niño" matches "santo nino"; case and accents don't matter. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * All 86 Butuan barangays as native radios under a search box, plus "Outside Butuan", which
 * asks for the city. `value` is a PSGC code or OUTSIDE_BUTUAN.
 */
export function BarangayPicker({
  value,
  onChange,
  city,
  onCity,
  labels,
  error,
  cityError,
}: {
  value: string;
  onChange: (code: string) => void;
  city: string;
  onCity: (city: string) => void;
  labels: { legend: string; search: string; none: string; outside: string; city: string };
  error?: string | null;
  cityError?: string | null;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return q ? SORTED.filter((b) => fold(b.name).includes(q)) : SORTED;
  }, [query]);
  const selected = SORTED.find((b) => b.code === value);

  const option = (code: string, name: string) => (
    <label
      key={code}
      className={`flex min-h-12 cursor-pointer items-center gap-3 px-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:-outline-offset-3 has-[:focus-visible]:outline-sky-deep ${
        value === code ? 'bg-sky-pale font-semibold' : 'hover:bg-sky-pale/60'
      }`}
    >
      <input
        type="radio"
        name={`${id}-barangay`}
        value={code}
        checked={value === code}
        onChange={() => onChange(code)}
        className="size-5 accent-sky-deep"
      />
      {name}
    </label>
  );

  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-1.5 text-[0.95rem] font-semibold">{labels.legend}</legend>
      <label htmlFor={`${id}-search`} className="sr-only">
        {labels.search}
      </label>
      <input
        id={`${id}-search`}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={selected ? selected.name : labels.search}
        autoComplete="off"
        enterKeyHint="search"
        className={`min-h-12 w-full rounded-t-[var(--radius-card)] border bg-white px-3 outline-none placeholder:text-ink/60 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-deep ${
          error ? 'border-2 border-ink' : 'border-control'
        }`}
      />
      <div className="max-h-60 overflow-y-auto rounded-b-[var(--radius-card)] border border-t-0 border-control">
        {shown.map((b) => option(b.code, b.name))}
        {shown.length === 0 && <p className="px-3 py-3 text-ink/75">{labels.none}</p>}
        {option(OUTSIDE_BUTUAN, labels.outside)}
      </div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
      {value === OUTSIDE_BUTUAN && (
        <div className="mt-3">
          <label htmlFor={`${id}-city`} className="mb-1.5 block text-[0.95rem] font-semibold">
            {labels.city}
          </label>
          <input
            id={`${id}-city`}
            value={city}
            maxLength={80}
            autoComplete="address-level2"
            aria-invalid={cityError ? true : undefined}
            aria-describedby={cityError ? `${id}-city-error` : undefined}
            onChange={(e) => onCity(e.target.value)}
            className={`min-h-12 w-full rounded-[var(--radius-card)] border bg-white px-3 outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-deep ${
              cityError ? 'border-2 border-ink' : 'border-control'
            }`}
          />
          <FieldError id={`${id}-city-error`}>{cityError}</FieldError>
        </div>
      )}
    </fieldset>
  );
}
