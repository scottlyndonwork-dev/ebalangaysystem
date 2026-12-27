'use client';

import type { WaitlistRole } from '@ebalangay/shared';
import type { ReactNode } from 'react';

/** Customer or business. Native radios, so keyboards and screen readers get the usual behavior. */
export function RoleSwitch({
  value,
  onChange,
  labels,
  icons,
}: {
  value: WaitlistRole;
  onChange: (role: WaitlistRole) => void;
  labels: { legend: string; customer: string; business: string };
  icons?: { customer: ReactNode; business: ReactNode };
}) {
  const option = (role: WaitlistRole, text: string, icon?: ReactNode) => (
    <label
      className={`flex min-h-12 flex-1 cursor-pointer max-md:min-h-13 max-md:border-transparent items-center justify-center gap-1.5 rounded-xl border px-2.5 text-center text-[0.9rem] leading-tight font-semibold transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-deep ${
        value === role
          ? 'border-sky bg-sky text-ink'
          : 'border-control bg-white text-ink hover:bg-sky-pale'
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
      {icon && <span aria-hidden>{icon}</span>}
      {text}
    </label>
  );
  return (
    // Phones: one joined control, like an app's segmented switch. Larger screens: two buttons.
    <fieldset className="flex gap-2 max-md:gap-1 max-md:rounded-2xl max-md:border max-md:border-line max-md:bg-white max-md:p-1 max-md:shadow-card">
      <legend className="sr-only">{labels.legend}</legend>
      {option('customer', labels.customer, icons?.customer)}
      {option('merchant_owner', labels.business, icons?.business)}
    </fieldset>
  );
}
