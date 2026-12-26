import { ErrorCode, TERMINAL_ORDER_STATUSES } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';

/** Why an account can't be deleted by its owner alone; support has to close these first. */
export type DeletionBlock = 'merchant_staff' | 'rider' | 'open_orders';

export async function deletionBlocks(tx: Tx, userId: string): Promise<DeletionBlock[]> {
  const [staff, rider, open] = await Promise.all([
    tx.merchantStaff.count({ where: { userId, isActive: true } }),
    tx.rider.count({ where: { userId } }),
    tx.order.count({
      where: { customerId: userId, status: { notIn: [...TERMINAL_ORDER_STATUSES] } },
    }),
  ]);
  const blocks: DeletionBlock[] = [];
  if (staff) blocks.push('merchant_staff');
  if (rider) blocks.push('rider');
  if (open) blocks.push('open_orders');
  return blocks;
}

/**
 * Deletes an account at its owner's request (RA 10173). Personal details, sign-ins, devices,
 * addresses, waitlist details and questionnaire answers are removed. The users row stays,
 * emptied, so finished orders and ledgers keep a valid reference without saying who it was.
 * Consents stay as a record of what was agreed; any still granted are withdrawn. Safe to repeat.
 */
export async function deleteAccount(tx: Tx, userId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ deleted_at: Date | null }[]>`
    SELECT deleted_at FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row || row.deleted_at) return;

  const blocks = await deletionBlocks(tx, userId);
  if (blocks.length) {
    throw new AppError(ErrorCode.CONFLICT, 'Contact support to delete this account', {
      reasons: blocks,
    });
  }

  // Answers go with the account: the link is the only tie, so delete the responses through it.
  await tx.surveyResponse.deleteMany({ where: { link: { userId } } });
  await tx.waitlistProfile.updateMany({
    where: { referredById: userId },
    data: { referredById: null },
  });
  await tx.waitlistProfile.deleteMany({ where: { userId } });
  await tx.waitlistSignup.deleteMany({ where: { userId } });
  await tx.refreshToken.deleteMany({ where: { userId } });
  await tx.userDevice.deleteMany({ where: { userId } });
  await tx.address.deleteMany({ where: { userId } });
  await tx.notification.deleteMany({ where: { userId } });
  await tx.notificationPreference.deleteMany({ where: { userId } });
  await tx.follower.deleteMany({ where: { userId } });
  await tx.cart.deleteMany({ where: { userId } });
  await tx.customerHabit.deleteMany({ where: { userId } });
  await tx.merchantStaff.deleteMany({ where: { userId } });

  for (const purpose of ['marketing', 'research_contact'] as const) {
    const last = await tx.consent.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { granted: true, textVersion: true },
    });
    if (last?.granted) {
      await tx.consent.create({
        data: { userId, purpose, granted: false, textVersion: last.textVersion },
      });
    }
  }

  await tx.user.update({
    where: { id: userId },
    data: {
      phone: null,
      email: null,
      firstName: '',
      lastName: '',
      avatarUrl: null,
      passwordHash: null,
      totpSecretEnc: null,
      totpEnabledAt: null,
      referralCode: null,
      status: 'deleted',
      deletedAt: new Date(),
    },
  });
}
