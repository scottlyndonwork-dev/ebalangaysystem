import { Card } from '@ebalangay/ui-web';
import { Brand } from '@/components/brand';
import { LanguageSwitcher } from '@/components/language-switcher';
import { SignOutButton } from '@/components/sign-out-button';
import { getLocale, getT } from '@/lib/locale';
import { getMe, getMyMerchants } from '@/lib/server-api';

export default async function HomePage() {
  const [t, locale, me, stores] = await Promise.all([
    getT(),
    getLocale(),
    getMe(),
    getMyMerchants(),
  ]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-4">
      <div className="flex items-center justify-between">
        <Brand name={t('merchant:brand')} />
        <div className="flex items-center gap-2">
          <LanguageSwitcher locale={locale} signedIn />
          <SignOutButton />
        </div>
      </div>
      <Card className="p-6">
        <p className="text-sm text-muted-foreground">{me.phone}</p>
        <h1 className="text-lg font-semibold">
          {stores.length
            ? t('merchant:home.storeCount', { count: stores.length })
            : t('merchant:home.noStores')}
        </h1>
      </Card>
    </main>
  );
}
