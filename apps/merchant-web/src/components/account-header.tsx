import { getLocale, getT } from '@/lib/locale';
import { getMe } from '@/lib/server-api';
import { Brand } from './brand';
import { UserMenu } from './shell/user-menu';

/** Top bar for pages that don't belong to one store. */
export async function AccountHeader() {
  const [t, locale, me] = await Promise.all([getT(), getLocale(), getMe()]);
  return (
    <header className="flex items-center justify-between">
      <Brand name={t('merchant:brand')} />
      <UserMenu user={me} locale={locale} />
    </header>
  );
}
