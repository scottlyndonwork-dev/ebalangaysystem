'use client';

import type { WaitlistRole } from '@ebalangay/shared';

/** Customer or business. Native radios, so keyboards and screen readers get the usual behavior. */
export function RoleSwitch({
  value,
  onChange,
  labels,
}: {
  value: WaitlistRole;
  onChange: (role: WaitlistRole) => void;
  labels: { legend: string; customer: string; business: string };
}) {
  const option = (role: WaitlistRole, text: string) => (
    <label
      className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-[10px] px-3 text-center text-[0.95rem] leading-tight font-semibold transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-deep ${
        value === role ? 'bg-sky-deep text-white' : 'text-ink hover:bg-sky-pale'
      }`}
    >
      <input
        type="radio"
        name="role"
        value={role}
        checked={value === role}
        onChange={() => onChange(role)}
        className="sr-only"
      />
      {text}
    </label>
  );
  return (
    <fieldset className="flex gap-1 rounded-[var(--radius-card)] border border-control bg-white p-1">
      <legend className="sr-only">{labels.legend}</legend>
      {option('customer', labels.customer)}
      {option('merchant_owner', labels.business)}
    </fieldset>
  );
}
