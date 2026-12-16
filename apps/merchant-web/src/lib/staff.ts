import {
  type MerchantAccess,
  type MerchantPermission,
  type MerchantStaff,
  STAFF_ROLE_PRESETS,
  type StaffRolePreset,
  type UpdateStaffInput,
} from '@ebalangay/shared';

export const STAFF_TABS = ['team', 'activity'] as const;
export type StaffTab = (typeof STAFF_TABS)[number];

export const staffPath = (storeId: string, tab: StaffTab): string =>
  `/s/${storeId}/staff${tab === 'team' ? '' : `/${tab}`}`;

/** Roles a person can be given here; a store's owner is set when it applies. */
export const STAFF_ROLES = ['manager', 'cashier', 'kitchen'] as const satisfies StaffRolePreset[];

/** The signed-in person's rights in the store. */
export type Viewer = Pick<MerchantAccess, 'isOwner' | 'permissions'> & { userId: string };

const sameAccess = (a: readonly MerchantPermission[], b: readonly MerchantPermission[]) =>
  a.length === b.length && a.every((p) => b.includes(p));

/** A role's usual access, without what the viewer may not give away. */
export const rolePermissions = (role: StaffRolePreset, viewer: Viewer): MerchantPermission[] =>
  STAFF_ROLE_PRESETS[role].filter((p) => viewer.permissions.includes(p));

export const isCustomAccess = (s: Pick<MerchantStaff, 'rolePreset' | 'permissions'>): boolean =>
  s.rolePreset !== 'owner' && !sameAccess(s.permissions, STAFF_ROLE_PRESETS[s.rolePreset]);

/**
 * What the viewer may change about someone. The API has the last word; this only hides buttons
 * that it would refuse.
 */
export function staffRights(s: MerchantStaff, viewer: Viewer) {
  const isSelf = s.userId === viewer.userId;
  const isOwner = s.rolePreset === 'owner';
  const within = viewer.isOwner || s.permissions.every((p) => viewer.permissions.includes(p));
  return {
    isSelf,
    rename: viewer.isOwner || !isOwner,
    access: !isSelf && !isOwner && within,
    toggle: !isSelf && (viewer.isOwner || !isOwner) && within,
  };
}

export interface StaffValues {
  displayName: string;
  rolePreset: StaffRolePreset;
  permissions: MerchantPermission[];
}

/** Only what changed: the API refuses any access change to yourself, even to the same access. */
export function staffChanges(before: StaffValues, after: StaffValues): UpdateStaffInput {
  const roleChanged = before.rolePreset !== after.rolePreset;
  return {
    ...(before.displayName !== after.displayName ? { displayName: after.displayName } : {}),
    ...(roleChanged ? { rolePreset: after.rolePreset } : {}),
    // A role sent alone would reset the access to that role's usual list.
    ...(roleChanged || !sameAccess(before.permissions, after.permissions)
      ? { permissions: after.permissions }
      : {}),
  };
}

/** Logged changes with their own sentence (merchant:staff.actions); others read "another change". */
const ACTIONS = [
  'merchant.application.create',
  'merchant.application.submit',
  'merchant.application.approve',
  'merchant.application.reject',
  'merchant.document.add',
  'merchant.document.delete',
  'merchant.document.view',
  'merchant.document.approve',
  'merchant.document.reject',
  'merchant.profile.update',
  'merchant.tags.update',
  'merchant.hours.update',
  'merchant.holiday.upsert',
  'merchant.holiday.delete',
  'merchant.pause',
  'merchant.resume',
  'merchant.plan.choose',
  'merchant.staff.invite',
  'merchant.staff.update',
  'merchant.staff.deactivate',
  'merchant.staff.reactivate',
  'merchant.staff.remove',
  'merchant.payout_account.add',
  'merchant.payout_account.remove',
  'merchant.payout_account.default',
  'merchant.verified_badge.grant',
  'merchant.verified_badge.revoke',
  'voucher.create',
  'voucher.update',
  'story.create',
  'story.delete',
  'flash_sale.create',
  'flash_sale.items',
  'flash_sale.leave',
  'flash_sale.stop',
] as const;

export const isKnownAction = (action: string): action is (typeof ACTIONS)[number] =>
  (ACTIONS as readonly string[]).includes(action);
