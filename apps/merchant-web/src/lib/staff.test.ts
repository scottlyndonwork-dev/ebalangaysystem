import { ALL_MERCHANT_PERMISSIONS, type MerchantStaff } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { isCustomAccess, rolePermissions, staffChanges, staffRights, type Viewer } from './staff';

const owner: Viewer = {
  userId: 'owner',
  isOwner: true,
  permissions: [...ALL_MERCHANT_PERMISSIONS],
};
const lead: Viewer = {
  userId: 'lead',
  isOwner: false,
  permissions: ['orders.manage', 'pos.use', 'staff.manage'],
};
const person = (over: Partial<MerchantStaff> = {}): MerchantStaff => ({
  id: 's1',
  merchantId: 'm1',
  userId: 'u1',
  displayName: 'Jun',
  rolePreset: 'cashier',
  permissions: ['orders.manage', 'pos.use'],
  isActive: true,
  phone: '+639171234567',
  createdAt: '2026-12-16T00:00:00.000Z',
  ...over,
});
const ownerRow = person({
  userId: 'owner',
  rolePreset: 'owner',
  permissions: [...ALL_MERCHANT_PERMISSIONS],
});

describe('staff rules', () => {
  it('offers a role only with access the viewer has', () => {
    expect(rolePermissions('kitchen', owner)).toEqual(['orders.manage', 'inventory.edit']);
    expect(rolePermissions('kitchen', lead)).toEqual(['orders.manage']);
  });

  it('calls access custom when it differs from the role, in any order', () => {
    expect(isCustomAccess(person({ permissions: ['pos.use', 'orders.manage'] }))).toBe(false);
    expect(isCustomAccess(person({ permissions: ['pos.use'] }))).toBe(true);
    expect(isCustomAccess(ownerRow)).toBe(false);
  });

  it('never lets people change their own access', () => {
    const nameOnly = { isSelf: true, rename: true, access: false, toggle: false };
    expect(staffRights(ownerRow, owner)).toEqual(nameOnly);
    expect(staffRights(person({ userId: 'lead' }), lead)).toEqual(nameOnly);
  });

  it('keeps owners and people with more access out of reach of a team lead', () => {
    expect(staffRights(person(), lead)).toMatchObject({ access: true, toggle: true });
    expect(staffRights(ownerRow, lead)).toMatchObject({
      rename: false,
      access: false,
      toggle: false,
    });
    expect(staffRights(person({ permissions: ['finance.view'] }), lead)).toMatchObject({
      rename: true,
      access: false,
      toggle: false,
    });
    expect(staffRights({ ...ownerRow, userId: 'other' }, owner)).toMatchObject({
      access: false,
      toggle: true,
    });
  });

  it('sends only what changed, and the access together with a new role', () => {
    const jun = person();
    expect(staffChanges(jun, { ...jun, displayName: 'Junjun' })).toEqual({ displayName: 'Junjun' });
    expect(staffChanges(jun, { ...jun, permissions: ['pos.use', 'orders.manage'] })).toEqual({});
    expect(staffChanges(jun, { ...jun, permissions: ['pos.use'] })).toEqual({
      permissions: ['pos.use'],
    });
    expect(staffChanges(jun, { ...jun, rolePreset: 'kitchen' })).toEqual({
      rolePreset: 'kitchen',
      permissions: jun.permissions,
    });
  });
});
