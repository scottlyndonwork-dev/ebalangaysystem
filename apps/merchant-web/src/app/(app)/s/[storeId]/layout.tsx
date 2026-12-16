import { StoreShell } from '@/components/shell/store-shell';
import { getLocale, getT } from '@/lib/locale';
import { getMe, getMyMerchants } from '@/lib/server-api';
import { getStore } from '@/lib/store';

export default async function StoreLayout({ params, children }: LayoutProps<'/s/[storeId]'>) {
  const { storeId } = await params;
  const [{ access, profile }, user, stores, locale, t] = await Promise.all([
    getStore(storeId),
    getMe(),
    getMyMerchants(),
    getLocale(),
    getT(),
  ]);
  return (
    <StoreShell user={user} locale={locale} stores={stores} access={access} profile={profile}>
      {profile.status === 'active' ? null : (
        <div className="mb-4 rounded-md bg-accent-soft px-4 py-3 text-sm font-medium">
          {t(`merchant:storeStatus.${profile.status}`)}
        </div>
      )}
      {children}
    </StoreShell>
  );
}
