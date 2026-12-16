import { Button } from '@ebalangay/ui-web';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AccountHeader } from '@/components/account-header';
import { Notice } from '@/components/notice';
import { LAST_STORE_COOKIE } from '@/lib/cookie-names';
import { getT } from '@/lib/locale';
import { getMyMerchants } from '@/lib/server-api';

/** Opens the store used last, or the first one. */
export default async function HomePage() {
  const stores = await getMyMerchants();
  const last = (await cookies()).get(LAST_STORE_COOKIE)?.value;
  const store = stores.find((s) => s.id === last) ?? stores[0];
  if (store) redirect(`/s/${store.id}/dashboard`);

  const t = await getT();
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-4">
      <AccountHeader />
      <main>
        <Notice title={t('merchant:home.noStores')} body={t('merchant:home.staffHint')}>
          <Button asChild className="mt-4">
            <Link href="/open-store">{t('merchant:home.openStore')}</Link>
          </Button>
        </Notice>
      </main>
    </div>
  );
}
