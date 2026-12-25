import { isApiClientError } from '@ebalangay/api-client/core';
import { Card } from '@ebalangay/ui-web';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/brand';
import { LanguageSwitcher } from '@/components/language-switcher';
import { getLocale, getT } from '@/lib/locale';
import { serverApi } from '@/lib/server-api';
import { ACCESS_COOKIE, safeNextPath } from '@ebalangay/api-client/server';
import { LoginForm } from './login-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:login.metaTitle') };
}

/** Asks the API, because a cookie the API no longer accepts must not bounce between pages. */
async function isSignedIn(): Promise<boolean> {
  if (!(await cookies()).has(ACCESS_COOKIE)) return false;
  try {
    await (await serverApi()).auth.me();
    return true;
  } catch (err) {
    if (isApiClientError(err)) return false;
    throw err;
  }
}

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next } = await searchParams;
  const target = safeNextPath(typeof next === 'string' ? next : null);
  if (await isSignedIn()) redirect(target);
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface p-4">
      <div className="flex w-full max-w-md items-center justify-between">
        <Brand name={t('merchant:brand')} />
        <LanguageSwitcher locale={locale} />
      </div>
      <Card className="w-full max-w-md p-6">
        <h1 className="text-xl font-semibold">{t('merchant:login.title')}</h1>
        <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('merchant:login.subtitle')}</p>
        <LoginForm next={target} />
      </Card>
    </main>
  );
}
