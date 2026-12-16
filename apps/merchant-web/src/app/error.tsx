'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { startTransition } from 'react';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const { t } = useTranslation(['merchant', 'common']);
  const router = useRouter();
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });
  return (
    <main className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">{t('errorPage.title')}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t('errorPage.body')}</p>
      <Button onClick={retry}>{t('common:actions.retry')}</Button>
    </main>
  );
}
