'use client';

import { useId } from 'react';
import { formatNational, nationalDigits } from '@/lib/phone';
import { FieldError } from './field-error';

/** Fixed +63 in front; keeps the 10 national digits however they were typed or pasted. */
export function PhoneField({
  digits,
  onDigits,
  labels,
  error,
  inputRef,
}: {
  digits: string;
  onDigits: (digits: string) => void;
  labels: { label: string; prefix: string; placeholder: string };
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.95rem] font-semibold">
        {labels.label}
      </label>
      <div
        className={`flex min-h-13 overflow-hidden rounded-[var(--radius-card)] border bg-white focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sky-deep ${
          error ? 'border-2 border-ink' : 'border-control'
        }`}
      >
        <span
          aria-hidden
          className="flex items-center border-r border-line bg-sky-pale px-3 text-lg font-semibold"
        >
          {labels.prefix}
        </span>
        <input
          ref={inputRef}
          id={id}
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={labels.placeholder}
          aria-label={`${labels.label} ${labels.prefix}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={formatNational(digits)}
          onChange={(e) => onDigits(nationalDigits(e.target.value))}
          className="min-w-0 flex-1 bg-transparent px-3 text-lg tracking-wide outline-none placeholder:text-ink/45"
        />
      </div>
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
