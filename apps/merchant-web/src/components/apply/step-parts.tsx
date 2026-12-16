'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { applyPath, type ApplyStep, pageAfter } from '@/lib/apply';

export function StepIntro({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/** For steps that save as you go. Unfinished steps can be skipped; the last page lists them. */
export function ContinueLink({
  storeId,
  step,
  secondary,
}: {
  storeId: string;
  step: ApplyStep;
  secondary?: boolean;
}) {
  const { t } = useTranslation('merchant');
  return (
    <Button asChild variant={secondary ? 'outline' : 'default'} className="mt-6 self-start">
      <Link href={applyPath(storeId, pageAfter(step))}>{t('apply.continue')}</Link>
    </Button>
  );
}

export function Optional({ children }: { children: ReactNode }) {
  const { t } = useTranslation('merchant');
  return (
    <>
      {children} <span className="font-normal text-muted-foreground">({t('apply.optional')})</span>
    </>
  );
}
