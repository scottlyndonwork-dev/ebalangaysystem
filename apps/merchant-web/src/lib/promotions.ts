/** Tabs of the promotions page, in menu order; vouchers and sales join in later steps. */
export const PROMOTION_TABS = ['discounts'] as const;
export type PromotionTab = (typeof PROMOTION_TABS)[number];

export const promotionsPath = (storeId: string, tab: PromotionTab): string =>
  tab === 'discounts' ? `/s/${storeId}/promotions` : `/s/${storeId}/promotions/${tab}`;
