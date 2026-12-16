import Link from 'next/link';
import { StoreShell } from '@/components/shell/store-shell';
import { canEditApplication } from '@/lib/apply';
import { getLocale, getT } from '@/lib/locale';
import { getMe, getMyMerchants } from '@/lib/server-api';
import { getStore } from '@/lib/store';
import { socketUrl } from '@/lib/upstream';

export default async function StoreLayout({ params, children }: LayoutProps<'/s/[storeId]'>) {
  const { storeId } = await params;
  const [{ access, profile }, user, stores, locale, t] = await Promise.all([
    getStore(storeId),
    getMe(),
    getMyMerchants(),
    getLocale(),
    getT(),
  ]);
  const applying = profile.status === 'pending_review' || canEditApplication(profile.status);
  return (
    <StoreShell
      user={user}
      locale={locale}
      stores={stores}
      access={access}
      profile={profile}
      socketUrl={socketUrl()}
    >
      {profile.status === 'active' ? null : (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-accent-soft px-4 py-3 text-sm font-medium">
          <p>{t(`merchant:storeStatus.${profile.status}`)}</p>
          {access.isOwner && applying ? (
            <Link href={`/apply/${profile.id}`} className="underline underline-offset-4">
              {t('merchant:apply.seeStatus')}
            </Link>
          ) : null}
        </div>
      )}
      {children}
    </StoreShell>
  );
}
