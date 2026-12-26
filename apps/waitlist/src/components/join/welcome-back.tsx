'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import { useEffect, useState } from 'react';
import { takeWelcomeBack } from '@/lib/pending';

/** Shown on the first page after the code when the number was already on the list. */
export function WelcomeBack({ t }: { t: WaitlistResources }) {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(takeWelcomeBack()), []);
  if (!show) return null;
  return (
    <p
      role="status"
      className="mb-5 rounded-[var(--radius-card)] bg-sky-pale px-4 py-3 font-semibold"
    >
      {t.join.messages.alreadyRegistered}
    </p>
  );
}
