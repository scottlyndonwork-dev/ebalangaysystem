'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantAccess, MerchantProfile, MyMerchant, User } from '@ebalangay/shared';
import { AppShell, Select } from '@ebalangay/ui-web';
import {
  Boxes,
  CalendarClock,
  ChartColumn,
  CircleHelp,
  Film,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  Package,
  ReceiptText,
  Settings,
  Star,
  TicketPercent,
  Truck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { LAST_STORE_COOKIE, rememberChoice } from '@/lib/cookie-names';
import { type SectionSlug, visibleSections } from '@/lib/sections';
import { Brand } from '../brand';
import { LiveUpdates } from './live-updates';
import { NotificationBell } from './notification-bell';
import { OpenToggle } from './open-toggle';
import { UserMenu } from './user-menu';

const ICONS: Record<SectionSlug, LucideIcon> = {
  dashboard: LayoutDashboard,
  orders: ReceiptText,
  catalog: Package,
  inventory: Boxes,
  'menu-schedules': CalendarClock,
  wholesale: Truck,
  promotions: TicketPercent,
  stories: Film,
  ads: Megaphone,
  customers: Users,
  reviews: Star,
  analytics: ChartColumn,
  finance: Wallet,
  staff: UserCog,
  settings: Settings,
  support: CircleHelp,
};

export function StoreShell({
  user,
  locale,
  stores,
  access,
  profile,
  socketUrl,
  children,
}: {
  user: User;
  locale: Locale;
  stores: readonly MyMerchant[];
  access: MerchantAccess;
  profile: MerchantProfile;
  socketUrl: string | null;
  children: ReactNode;
}) {
  const { t } = useTranslation('merchant');
  const pathname = usePathname();
  const storeId = profile.id;
  useEffect(() => rememberChoice(LAST_STORE_COOKIE, storeId), [storeId]);

  const nav = visibleSections({
    permissions: access.permissions,
    businessType: profile.businessType,
    wholesaleEnabled: profile.wholesaleEnabled,
  }).map((slug) => {
    const href = `/s/${storeId}/${slug}`;
    return {
      href,
      label: t(`nav.${slug}`),
      icon: ICONS[slug],
      active: pathname === href || pathname.startsWith(`${href}/`),
    };
  });

  return (
    <AppShell
      brand={<Brand name={t('brand')} />}
      nav={nav}
      linkComponent={Link}
      labels={{
        navigation: t('nav.label'),
        openMenu: t('nav.open'),
        closeMenu: t('nav.close'),
        collapseSidebar: t('nav.collapse'),
        expandSidebar: t('nav.expand'),
      }}
      title={<StoreSwitcher stores={stores} current={profile} />}
      topbarActions={
        <>
          <OpenToggle
            key={storeId}
            initial={profile}
            canChange={access.permissions.includes('orders.manage')}
            locale={locale}
          />
          <NotificationBell locale={locale} />
          <UserMenu user={user} locale={locale} />
        </>
      }
    >
      <LiveUpdates
        url={socketUrl}
        storeId={storeId}
        orderAlerts={access.permissions.includes('orders.manage')}
      >
        {children}
      </LiveUpdates>
    </AppShell>
  );
}

function StoreSwitcher({
  stores,
  current,
}: {
  stores: readonly MyMerchant[];
  current: MerchantProfile;
}) {
  const { t } = useTranslation('merchant');
  const router = useRouter();
  if (stores.length < 2) return current.name;
  return (
    <Select
      aria-label={t('storeSwitcher')}
      value={current.id}
      onValueChange={(id) => router.push(`/s/${id}/dashboard`)}
      options={stores.map((s) => ({ value: s.id, label: s.name }))}
      className="max-w-64 border-0 px-2 text-base font-semibold hover:bg-muted"
    />
  );
}
