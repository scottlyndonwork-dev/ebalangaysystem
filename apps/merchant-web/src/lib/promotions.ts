/** Tabs of the promotions page, in menu order. */
export const PROMOTION_TABS = [
  'discounts',
  'vouchers',
  'flashSales',
  'events',
  'stories',
  'followers',
] as const;
export type PromotionTab = (typeof PROMOTION_TABS)[number];

const SEGMENT: Record<PromotionTab, string> = {
  discounts: '',
  vouchers: '/vouchers',
  flashSales: '/flash-sales',
  events: '/events',
  stories: '/stories',
  followers: '/followers',
};

export const promotionsPath = (storeId: string, tab: PromotionTab): string =>
  `/s/${storeId}/promotions${SEGMENT[tab]}`;
