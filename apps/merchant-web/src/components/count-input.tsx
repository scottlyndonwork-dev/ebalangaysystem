'use client';
import { Input } from '@ebalangay/ui-web';
import type { ComponentProps } from 'react';

/** A whole number, or null while empty. */
export function CountInput({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <Input
      inputMode="numeric"
      autoComplete="off"
      maxLength={7}
      className="tabular-nums"
      {...props}
      value={value ?? ''}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '');
        onChange(digits ? Number(digits) : null);
      }}
    />
  );
}
