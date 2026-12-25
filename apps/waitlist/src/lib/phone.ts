import { normalizePhPhone } from '@ebalangay/shared';

/**
 * What the visitor typed after the fixed +63, as the 10 national digits (9XXXXXXXXX) as far as
 * they go. Accepts 0917..., 917..., +63917... and 63917..., with spaces or dashes.
 */
export function nationalDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('63') && d.length > 10) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
}

/** +639XXXXXXXXX, or null while the number is incomplete or not a mobile number. */
export function toE164(input: string): string | null {
  const e164 = normalizePhPhone(`0${nationalDigits(input)}`);
  return /^\+639\d{9}$/.test(e164) ? e164 : null;
}

/** "917 123 4567" as the visitor types. */
export function formatNational(digits: string): string {
  const d = digits.slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join(' ');
}

/** "+63 917 *** 4567": enough to recognise, not enough to copy. */
export function maskPhone(e164: string): string {
  const d = e164.replace(/^\+63/, '');
  return `+63 ${d.slice(0, 3)} *** ${d.slice(6)}`;
}
