import type { MerchantStatus } from '@ebalangay/shared';
import { Card, cn } from '@ebalangay/ui-web';
import { Check } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  APPLY_STEPS,
  type ApplyPage,
  applyPath,
  type ApplyStep,
  canEditApplication,
} from '@/lib/apply';
import { getT } from '@/lib/locale';
import { AccountHeader } from '../account-header';

const PAGES: readonly ApplyPage[] = [...APPLY_STEPS, 'status'];

/** Page frame with the step list. Before the draft exists (`storeId` null) steps aren't links. */
export async function ApplyFrame({
  storeId,
  page,
  done,
  status = 'draft',
  children,
}: {
  storeId: string | null;
  page: ApplyPage;
  done: readonly ApplyStep[];
  status?: MerchantStatus;
  children: ReactNode;
}) {
  const t = await getT();
  const editable = canEditApplication(status);
  return (
    <div className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 p-4">
      <AccountHeader />
      <main className="flex flex-col gap-4 pb-10">
        <h1 className="text-xl font-semibold">{t('merchant:apply.title')}</h1>
        {editable ? (
          <nav aria-label={t('merchant:apply.stepsLabel')}>
            <ol className="flex flex-wrap gap-1">
              {PAGES.map((p, i) => {
                const isDone = p !== 'status' && done.includes(p);
                const body = (
                  <>
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs',
                        isDone && 'border-primary bg-primary text-primary-foreground',
                      )}
                    >
                      {isDone ? <Check className="size-3.5" /> : i + 1}
                    </span>
                    {t(`merchant:apply.steps.${p}`)}
                    {isDone ? (
                      <span className="sr-only">({t('merchant:apply.stepDone')})</span>
                    ) : null}
                  </>
                );
                const className = cn(
                  'flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm',
                  p === page ? 'bg-primary-soft font-semibold' : 'text-muted-foreground',
                );
                return (
                  <li key={p}>
                    {storeId ? (
                      <Link
                        href={applyPath(storeId, p)}
                        aria-current={p === page ? 'step' : undefined}
                        className={cn(className, 'hover:bg-muted')}
                      >
                        {body}
                      </Link>
                    ) : (
                      <span aria-current={p === page ? 'step' : undefined} className={className}>
                        {body}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        ) : null}
        <Card className="p-5 sm:p-6">{children}</Card>
      </main>
    </div>
  );
}
