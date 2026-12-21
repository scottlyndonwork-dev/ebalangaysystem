import { STAFF_ROLE_PRESETS } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { canOpen, SECTIONS, visibleSections } from './sections';

const as = (preset: keyof typeof STAFF_ROLE_PRESETS) => ({
  permissions: STAFF_ROLE_PRESETS[preset],
  businessType: 'restaurant' as const,
  wholesaleEnabled: false,
});

describe('store menu', () => {
  it('shows a cashier only their pages', () => {
    expect(visibleSections(as('cashier'))).toEqual(['dashboard', 'orders', 'reviews', 'support']);
  });

  it('keeps money, staff and settings from managers unless granted', () => {
    const manager = as('manager');
    for (const slug of ['finance', 'staff', 'settings'] as const) {
      expect(canOpen(slug, manager), slug).toBe(false);
    }
    expect(
      canOpen('finance', { ...manager, permissions: [...manager.permissions, 'finance.view'] }),
    ).toBe(true);
  });

  it('shows owners everything, and Wholesale only where it is sold', () => {
    expect(visibleSections(as('owner'))).toHaveLength(SECTIONS.length - 1);
    expect(visibleSections({ ...as('owner'), businessType: 'supplier' })).toHaveLength(
      SECTIONS.length,
    );
    expect(canOpen('wholesale', { ...as('owner'), wholesaleEnabled: true })).toBe(true);
    // For the orders; who may change prices is checked on the page.
    expect(canOpen('wholesale', { ...as('cashier'), wholesaleEnabled: true })).toBe(true);
  });
});
