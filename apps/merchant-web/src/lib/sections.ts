import {
  type BusinessType,
  hasWholesale,
  MerchantPermission as P,
  type MerchantPermission,
} from '@ebalangay/shared';

/**
 * The store menu and who may open each page. This only decides what to show: the API checks the
 * same permissions on every request.
 */
export const SECTIONS = [
  { slug: 'dashboard', permission: null },
  { slug: 'orders', permission: P.ORDERS_MANAGE },
  { slug: 'catalog', permission: P.CATALOG_EDIT },
  { slug: 'inventory', permission: P.INVENTORY_EDIT },
  { slug: 'menu-schedules', permission: P.CATALOG_EDIT },
  { slug: 'wholesale', permission: [P.CATALOG_EDIT, P.ORDERS_MANAGE], wholesaleOnly: true },
  { slug: 'promotions', permission: P.PROMOS_MANAGE },
  { slug: 'stories', permission: P.PROMOS_MANAGE },
  { slug: 'ads', permission: P.PROMOS_MANAGE },
  { slug: 'customers', permission: P.ANALYTICS_VIEW },
  { slug: 'reviews', permission: P.ORDERS_MANAGE },
  { slug: 'analytics', permission: P.ANALYTICS_VIEW },
  { slug: 'finance', permission: P.FINANCE_VIEW },
  { slug: 'staff', permission: P.STAFF_MANAGE },
  { slug: 'settings', permission: P.SETTINGS_EDIT },
  { slug: 'support', permission: null },
] as const satisfies readonly {
  slug: string;
  /** One of these is enough; null = everyone on the team. */
  permission: MerchantPermission | readonly MerchantPermission[] | null;
  wholesaleOnly?: boolean;
}[];

export type SectionSlug = (typeof SECTIONS)[number]['slug'];

export interface SectionAccess {
  permissions: readonly MerchantPermission[];
  businessType: BusinessType;
  wholesaleEnabled: boolean;
}

export const isSection = (slug: string): slug is SectionSlug =>
  SECTIONS.some((s) => s.slug === slug);

export function visibleSections({ permissions, ...store }: SectionAccess): SectionSlug[] {
  return SECTIONS.filter(
    (s) =>
      (!s.permission || [s.permission].flat().some((p) => permissions.includes(p))) &&
      (!('wholesaleOnly' in s) || hasWholesale(store)),
  ).map((s) => s.slug);
}

export const canOpen = (slug: SectionSlug, access: SectionAccess): boolean =>
  visibleSections(access).includes(slug);
