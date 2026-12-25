/** Tabs of the promotions page, in menu order. */
export const PROMOTION_TABS = [
  'discounts',
  'vouchers',
  'flashSales',
  'events',
  'stories',
  'followers',
  'ads',
] as const;
export type PromotionTab = (typeof PROMOTION_TABS)[number];

const SEGMENT: Record<PromotionTab, string> = {
  discounts: '',
  vouchers: '/vouchers',
  flashSales: '/flash-sales',
  events: '/events',
  stories: '/stories',
  followers: '/followers',
  ads: '/ads',
};

export const promotionsPath = (storeId: string, tab: PromotionTab): string =>
  `/s/${storeId}/promotions${SEGMENT[tab]}`;

/** One ad's page; `edit` opens its editor, `new` (as the id) a blank one. */
export const adPath = (storeId: string, adId: string, edit = false): string =>
  `${promotionsPath(storeId, 'ads')}/${adId}${edit ? '/edit' : ''}`;
