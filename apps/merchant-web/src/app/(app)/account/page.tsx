import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountHeader } from '@/components/account-header';
import { getT } from '@/lib/locale';
import { getMe, load } from '@/lib/server-api';
import { PasswordCard } from './password-card';
import { TwoStepCard } from './two-step-card';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:account.title') };
}

export default async function AccountPage() {
  const [t, me, security] = await Promise.all([getT(), getMe(), load((api) => api.me.security())]);
  const worksAtStore = me.roles.some((r) => r === 'merchant_owner' || r === 'merchant_staff');
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-4">
      <AccountHeader />
      <main className="flex flex-col gap-4">
        <div>
          <Link href="/" className="text-sm font-medium text-primary hover:underline">
            {t('merchant:account.backToStore')}
          </Link>
          <h1 className="mt-1 text-xl font-semibold">{t('merchant:account.title')}</h1>
        </div>
        <PasswordCard hasPassword={security.hasPassword} />
        <TwoStepCard enabled={security.totpEnabled} available={worksAtStore} />
      </main>
    </div>
  );
}
