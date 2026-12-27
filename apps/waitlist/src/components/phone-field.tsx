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
  withIcon = false,
  compactLabel = false,
}: {
  digits: string;
  onDigits: (digits: string) => void;
  labels: { label: string; prefix: string; placeholder: string };
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
  /** A phone glyph before the prefix. */
  withIcon?: boolean;
  /** On phones the label is read by screen readers only and the field grows for thumbs. */
  compactLabel?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label
        htmlFor={id}
        className={`mb-1.5 block text-[0.95rem] font-semibold ${compactLabel ? 'max-md:sr-only' : ''}`}
      >
        {labels.label}
      </label>
      <div
        className={`flex min-h-13 overflow-hidden rounded-[var(--radius-card)] border bg-white ${compactLabel ? 'max-md:min-h-15 max-md:rounded-2xl' : ''} focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sky-deep ${
          error ? 'border-2 border-ink' : 'border-control'
        }`}
      >
        <span
          aria-hidden
          className="flex items-center gap-2 border-r border-line bg-sky-pale px-3 text-lg font-semibold"
        >
          {withIcon && (
            <svg
              viewBox="0 0 24 24"
              className="size-5 text-sky-deep"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            >
              <path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.6 1.5C10.6 20 4 13.4 3.5 5.6A1.5 1.5 0 0 1 5 4z" />
            </svg>
          )}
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
