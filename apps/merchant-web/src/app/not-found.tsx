import Link from 'next/link';
import { getT } from '@/lib/locale';

export default async function NotFound() {
  const t = await getT();
  return (
    <main className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">{t('merchant:errorPage.notFoundTitle')}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {t('merchant:errorPage.notFoundBody')}
      </p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        {t('merchant:errorPage.home')}
      </Link>
    </main>
  );
}
