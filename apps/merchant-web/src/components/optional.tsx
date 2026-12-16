'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { ReactNode } from 'react';

/** Field label with "(optional)" after it. */
export function Optional({ children }: { children: ReactNode }) {
  const { t } = useTranslation('merchant');
  return (
    <>
      {children} <span className="font-normal text-muted-foreground">({t('apply.optional')})</span>
    </>
  );
}
