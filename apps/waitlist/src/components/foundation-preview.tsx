'use client';

import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import { useState } from 'react';
import { planksFor } from '@/lib/boat';
import { Boat } from './boat';
import { Button } from './button';
import { PhoneField } from './phone-field';
import { RoleSwitch } from './role-switch';

/** Phase 1 check of the building blocks; the landing page replaces it in phase 2. */
export function FoundationPreview({ t }: { t: WaitlistResources }) {
  const [role, setRole] = useState<WaitlistRole>('customer');
  const [digits, setDigits] = useState('');
  const [share, setShare] = useState(0);
  const hero = role === 'customer' ? t.hero.customer : t.hero.business;
  const placed = planksFor(share);
  return (
    <div className="flex flex-col gap-5">
      <RoleSwitch
        value={role}
        onChange={setRole}
        labels={{ legend: t.role.label, customer: t.role.customer, business: t.role.business }}
      />
      <p className="text-sm font-semibold text-sky-deep">{t.hero.label}</p>
      <h1 className="text-[2.25rem] leading-[1.1] font-bold tracking-tight">{hero.headline}</h1>
      <PhoneField
        digits={digits}
        onDigits={setDigits}
        labels={t.phone}
        error={digits.length > 0 && digits.length < 10 ? t.join.messages.numberShort : null}
      />
      <Button full>{hero.button}</Button>
      <Boat placed={placed} label={fill(t.boat.label, { placed, total: 10 })} />
      <Button variant="secondary" onClick={() => setShare((s) => (s >= 1 ? 0 : s + 0.1))}>
        +1
      </Button>
      <p>₱149 · ₱199 · ₱2,001-5,000</p>
    </div>
  );
}
