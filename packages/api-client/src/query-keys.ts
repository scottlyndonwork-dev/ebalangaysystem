import type { RoomKind } from '@ebalangay/shared';

const root = ['ebalangay'] as const;
type Filters = Record<string, unknown>;

/**
 * Every TanStack Query key comes from here so invalidation (mutations, socket events,
 * reconnects) can target exactly the right cache entries.
 */
export const queryKeys = {
  all: root,
  health: () => [...root, 'health'] as const,
  me: () => [...root, 'me'] as const,
  orders: {
    all: () => [...root, 'orders'] as const,
    lists: () => [...root, 'orders', 'list'] as const,
    list: (filters: Filters = {}) => [...root, 'orders', 'list', filters] as const,
    detail: (id: string) => [...root, 'orders', 'detail', id] as const,
    chat: (id: string) => [...root, 'orders', 'detail', id, 'chat'] as const,
    /** Under detail, so every order event refetches these too. */
    timeline: (id: string) => [...root, 'orders', 'detail', id, 'timeline'] as const,
    riderLocation: (id: string) => [...root, 'orders', 'detail', id, 'rider-location'] as const,
  },
  merchants: {
    all: () => [...root, 'merchants'] as const,
    list: (filters: Filters = {}) => [...root, 'merchants', 'list', filters] as const,
    detail: (id: string) => [...root, 'merchants', 'detail', id] as const,
    activity: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'activity', filters] as const,
    customers: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'customers', filters] as const,
    reviews: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'reviews', filters] as const,
    discounts: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'discounts', filters] as const,
    vouchers: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'vouchers', filters] as const,
    flashSales: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'flash-sales', filters] as const,
    stories: (id: string) => [...root, 'merchants', 'detail', id, 'stories'] as const,
    analytics: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'analytics', filters] as const,
    priceComparison: (id: string, productIds: readonly string[]) =>
      [...root, 'merchants', 'detail', id, 'price-comparison', productIds] as const,
    followerPushes: (id: string) =>
      [...root, 'merchants', 'detail', id, 'follower-pushes'] as const,
    adCampaigns: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'ad-campaigns', filters] as const,
    adOptions: (id: string) => [...root, 'merchants', 'detail', id, 'ad-options'] as const,
    /** Balance, ledger, settlements, payout accounts and ad spend; invalidate this after money moves. */
    finance: (id: string) => [...root, 'merchants', 'detail', id, 'finance'] as const,
    balance: (id: string) => [...root, 'merchants', 'detail', id, 'finance', 'balance'] as const,
    transactions: (id: string) =>
      [...root, 'merchants', 'detail', id, 'finance', 'transactions'] as const,
    settlements: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'finance', 'settlements', filters] as const,
    settlement: (id: string, settlementId: string) =>
      [...root, 'merchants', 'detail', id, 'finance', 'settlement', settlementId] as const,
    payoutAccounts: (id: string) =>
      [...root, 'merchants', 'detail', id, 'finance', 'payout-accounts'] as const,
    adSpend: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'finance', 'ad-spend', filters] as const,
    billing: (id: string) => [...root, 'merchants', 'detail', id, 'finance', 'billing'] as const,
    invoices: (id: string, filters: Filters = {}) =>
      [...root, 'merchants', 'detail', id, 'finance', 'invoices', filters] as const,
  },
  products: {
    all: () => [...root, 'products'] as const,
    byMerchant: (merchantId: string, filters: Filters = {}) =>
      [...root, 'products', 'merchant', merchantId, filters] as const,
    detail: (id: string) => [...root, 'products', 'detail', id] as const,
    /** Under products, so every product change also refetches the counts. */
    categories: (merchantId: string) => [...root, 'products', 'categories', merchantId] as const,
    schedules: (merchantId: string) => [...root, 'products', 'schedules', merchantId] as const,
    menuPreview: (merchantId: string, filters: Filters = {}) =>
      [...root, 'products', 'menu-preview', merchantId, filters] as const,
    /** Also under products: whatever changes stock announces a product change. */
    inventory: (merchantId: string, filters: Filters = {}) =>
      [...root, 'products', 'inventory', merchantId, filters] as const,
    movements: (merchantId: string, filters: Filters = {}) =>
      [...root, 'products', 'movements', merchantId, filters] as const,
    stockReport: (merchantId: string, filters: Filters = {}) =>
      [...root, 'products', 'stock-report', merchantId, filters] as const,
  },
  cart: { all: () => [...root, 'cart'] as const },
  riders: {
    me: () => [...root, 'riders', 'me'] as const,
    jobs: () => [...root, 'riders', 'jobs'] as const,
  },
  wallet: {
    all: () => [...root, 'wallet'] as const,
    transactions: () => [...root, 'wallet', 'transactions'] as const,
  },
  notifications: {
    all: () => [...root, 'notifications'] as const,
    list: () => [...root, 'notifications', 'list'] as const,
    unread: () => [...root, 'notifications', 'unread'] as const,
  },
  zones: { all: () => [...root, 'zones'] as const },
  support: {
    all: () => [...root, 'support'] as const,
    tickets: (filters: Filters = {}) => [...root, 'support', 'tickets', filters] as const,
    ticket: (id: string) => [...root, 'support', 'ticket', id] as const,
    messages: (id: string) => [...root, 'support', 'ticket', id, 'messages'] as const,
  },
  admin: {
    all: () => [...root, 'admin'] as const,
    metrics: () => [...root, 'admin', 'metrics'] as const,
  },
};

export type QueryKey = readonly unknown[];

/** What to refetch after reconnecting to a room (events may have been missed). */
export function keysForRoom(kind: RoomKind, id: string | null): QueryKey[] {
  switch (kind) {
    case 'order':
      return id ? [queryKeys.orders.detail(id)] : [];
    case 'merchant':
      return id
        ? [queryKeys.orders.all(), queryKeys.merchants.detail(id), queryKeys.products.all()]
        : [];
    case 'store':
      return id
        ? [queryKeys.merchants.detail(id), queryKeys.products.all(), queryKeys.cart.all()]
        : [];
    case 'user':
      return [
        queryKeys.me(),
        queryKeys.orders.lists(),
        queryKeys.notifications.all(),
        queryKeys.wallet.all(),
      ];
    case 'rider':
      return [queryKeys.riders.me(), queryKeys.riders.jobs(), queryKeys.orders.lists()];
    case 'zone':
      return [queryKeys.merchants.all(), queryKeys.cart.all()];
    case 'admin':
      return [queryKeys.admin.all()];
  }
}
