import {
  ErrorCode,
  WAITLIST_CONSENT_VERSION,
  type WaitlistBusinessType,
  type WaitlistMe,
  type WaitlistRole,
  type WaitlistVerifyResponse,
  type waitlistCodeInputSchema,
  type waitlistDetailsInputSchema,
  type waitlistVerifyInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Tx } from '../../db.js';
import type { User as DbUser } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { verifyTurnstile } from '../../lib/turnstile.js';
import { authService, clientInfo, type Session } from '../auth/service.js';
import { isUniqueViolation } from '../orders/place.js';
import { newReferralCode } from '../referrals/service.js';
import { deleteAccount } from '../users/deletion.js';

type CodeInput = z.output<typeof waitlistCodeInputSchema>;
type VerifyInput = z.output<typeof waitlistVerifyInputSchema>;
type DetailsInput = z.output<typeof waitlistDetailsInputSchema>;

/** +63 917 *** **67: enough to recognise, not enough to reuse. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/^\+63/, '');
  return `+63 ${d.slice(0, 3)} *** **${d.slice(-2)}`;
}

const nextNumber = async (tx: Tx, role: WaitlistRole): Promise<number> => {
  // Fixed sequence names, one per role; numbers are never reused, even after a rollback.
  const rows =
    role === 'customer'
      ? await tx.$queryRaw<{ n: number }[]>`SELECT nextval('waitlist_customer_no_seq')::int AS n`
      : await tx.$queryRaw<{ n: number }[]>`SELECT nextval('waitlist_merchant_no_seq')::int AS n`;
  const n = rows[0]?.n;
  if (!n) throw new Error('waitlist sequence returned nothing');
  return n;
};

export function waitlistService(app: FastifyInstance) {
  const { db, env } = app;
  const auth = authService(app);

  async function requestCode(input: CodeInput, req: FastifyRequest) {
    const client = clientInfo(req);
    if (
      env.TURNSTILE_SECRET_KEY &&
      !(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, input.turnstileToken, client.ip))
    ) {
      throw new AppError(ErrorCode.FORBIDDEN, 'The bot check failed. Please try again.', {
        reason: 'bot_check',
      });
    }
    return auth.requestOtp(input.phone, client, { locale: input.locale });
  }

  /** Adds the role and its number once; a second sign-up for the same role changes nothing. */
  async function addSignup(tx: Tx, user: DbUser, role: WaitlistRole) {
    const existing = await tx.waitlistSignup.findUnique({
      where: { userId_role: { userId: user.id, role } },
    });
    if (existing) return user;
    await tx.waitlistSignup.create({
      data: { userId: user.id, role, number: await nextNumber(tx, role) },
    });
    return user.roles.includes(role)
      ? user
      : tx.user.update({ where: { id: user.id }, data: { roles: { push: role } } });
  }

  async function createUser(tx: Tx, input: VerifyInput): Promise<DbUser> {
    const now = new Date();
    for (let attempt = 0; ; attempt++) {
      try {
        return await tx.user.create({
          data: {
            phone: input.phone,
            roles: [input.role],
            status: 'waitlisted',
            createdVia: 'waitlist',
            locale: input.locale,
            phoneVerifiedAt: now,
            lastLoginAt: now,
            referralCode: newReferralCode(),
          },
        });
      } catch (err) {
        // A clash on the random code is retried; a clash on the phone is a real error.
        if (attempt >= 3 || !isUniqueViolation(err)) throw err;
      }
    }
  }

  /**
   * The account is saved here, as soon as the code is right, before any question is asked.
   * Whether the number was already on the list is told only now, never before the code.
   */
  async function verify(
    input: VerifyInput,
    req: FastifyRequest,
  ): Promise<{ result: WaitlistVerifyResponse; session: Session | null }> {
    await auth.redeemOtp(input);
    const found = await db.user.findUnique({
      where: { phone: input.phone },
      include: { waitlistSignups: { select: { id: true } }, waitlistProfile: true },
    });
    if (
      found &&
      (found.deletedAt || (found.status !== 'active' && found.status !== 'waitlisted'))
    ) {
      throw new AppError(ErrorCode.FORBIDDEN, 'This account is not active. Contact support.');
    }
    const onList = (found?.waitlistSignups.length ?? 0) > 0;
    if (input.mode === 'login' && !onList) {
      return { result: { registered: false }, session: null };
    }

    const user = await db.$transaction(async (tx) => {
      let u = found
        ? await tx.user.update({
            where: { id: found.id },
            data: { lastLoginAt: new Date(), phoneVerifiedAt: found.phoneVerifiedAt ?? new Date() },
          })
        : await createUser(tx, input);
      if (input.mode === 'login') return u;

      u = await addSignup(tx, u, input.role);
      if (!found?.waitlistProfile) {
        const ref = input.attribution?.ref;
        const referrer = ref
          ? await tx.user.findUnique({ where: { referralCode: ref }, select: { id: true } })
          : null;
        await tx.waitlistProfile.create({
          data: {
            userId: u.id,
            signupRole: input.role,
            source: input.attribution?.source || null,
            campaign: input.attribution?.campaign || null,
            referredById: referrer && referrer.id !== u.id ? referrer.id : null,
          },
        });
      }
      if (!onList) {
        // "By continuing, you ... agree to the Terms and have read the Privacy Notice."
        await tx.consent.create({
          data: {
            userId: u.id,
            purpose: 'terms_privacy',
            granted: true,
            textVersion: WAITLIST_CONSENT_VERSION,
          },
        });
      }
      return u;
    });

    const session = await auth.createSession(user, 'waitlist', clientInfo(req));
    const profile = await db.waitlistProfile.findUnique({ where: { userId: user.id } });
    // Joining as a business adds business questions to the details step even if done before.
    const needsBusiness =
      input.mode === 'join' && input.role === 'merchant_owner' && !profile?.businessName;
    return {
      result: {
        registered: true,
        alreadyRegistered: onList,
        next:
          !profile?.detailsCompletedAt || needsBusiness
            ? 'details'
            : (await surveyInProgress(user.id))
              ? 'questions'
              : 'me',
      },
      session,
    };
  }

  /** Started the questions and left before the end: they come back to them. */
  const surveyInProgress = async (userId: string) =>
    (await db.surveyResponse.count({ where: { link: { userId }, completedAt: null } })) > 0;

  async function latestConsent(userId: string, purpose: 'marketing' | 'research_contact') {
    const row = await db.consent.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { granted: true },
    });
    return row?.granted ?? false;
  }

  /** Verified accounts only: every waitlist account is made by a right code; deleted ones have no profile. */
  async function barangayCount(code: string | null): Promise<WaitlistMe['barangayCount']> {
    if (!code) return null;
    const [people, customers] = await Promise.all([
      db.waitlistProfile.count({
        where: { barangayCode: code, detailsCompletedAt: { not: null }, user: { deletedAt: null } },
      }),
      db.waitlistSignup.count({
        where: {
          role: 'customer',
          user: {
            deletedAt: null,
            waitlistProfile: { barangayCode: code, detailsCompletedAt: { not: null } },
          },
        },
      }),
    ]);
    return { people, customers };
  }

  async function surveyStates(
    userId: string,
    roles: WaitlistRole[],
  ): Promise<WaitlistMe['surveys']> {
    const rows = await db.surveyResponse.findMany({
      where: { link: { userId } },
      select: { role: true, completedAt: true },
    });
    return roles.map((role) => {
      const row = rows.find((r) => r.role === role);
      return { role, state: !row ? 'none' : row.completedAt ? 'completed' : 'started' };
    });
  }

  async function me(userId: string): Promise<WaitlistMe> {
    const user = await db.user.findUnique({
      where: { id: userId },
      include: {
        waitlistSignups: { select: { role: true, number: true }, orderBy: { createdAt: 'asc' } },
        waitlistProfile: true,
      },
    });
    const profile = user?.waitlistProfile;
    if (!user || !profile || user.deletedAt) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, 'Sign in required');
    }
    const roles = user.waitlistSignups.map((s) => s.role as WaitlistRole);
    const [count, surveys] = await Promise.all([
      barangayCount(profile.barangayCode),
      surveyStates(userId, roles),
    ]);
    return {
      phoneMasked: maskPhone(user.phone ?? ''),
      firstName: user.firstName,
      email: user.email,
      signups: user.waitlistSignups.map((s) => ({
        role: s.role as WaitlistRole,
        number: s.number,
      })),
      signupRole: profile.signupRole as WaitlistRole,
      barangayCode: profile.barangayCode,
      outsideCity: profile.outsideCity,
      businessName: profile.businessName,
      businessType: profile.businessType as WaitlistBusinessType | null,
      news: await latestConsent(userId, 'marketing'),
      detailsCompleted: profile.detailsCompletedAt !== null,
      // A business role added later still needs its business name and type.
      next:
        !profile.detailsCompletedAt || (roles.includes('merchant_owner') && !profile.businessName)
          ? 'details'
          : (await surveyInProgress(userId))
            ? 'questions'
            : 'me',
      shareCode: user.referralCode,
      barangayCount: count,
      surveys,
    };
  }

  /** "Stop news" / "Send me news": a consent row only when the choice changes. */
  async function setNews(userId: string, news: boolean): Promise<WaitlistMe> {
    await me(userId);
    await db.$transaction(async (tx) => {
      const had = await tx.consent.findFirst({
        where: { userId, purpose: 'marketing' },
        orderBy: { createdAt: 'desc' },
        select: { granted: true },
      });
      if ((had?.granted ?? false) !== news) {
        await tx.consent.create({
          data: {
            userId,
            purpose: 'marketing',
            granted: news,
            textVersion: WAITLIST_CONSENT_VERSION,
          },
        });
      }
    });
    return me(userId);
  }

  async function deleteMe(userId: string): Promise<void> {
    await db.$transaction((tx) => deleteAccount(tx, userId));
  }

  async function saveDetails(userId: string, input: DetailsInput): Promise<WaitlistMe> {
    const current = await me(userId);
    const business =
      current.signupRole === 'merchant_owner' ||
      input.alsoBusiness ||
      current.signups.some((s) => s.role === 'merchant_owner');
    if (business && (!input.businessName || !input.businessType)) {
      throw new AppError(ErrorCode.VALIDATION_FAILED, 'Business name and type are required', {
        fields: ['businessName', 'businessType'],
      });
    }
    if (input.email) {
      const taken = await db.user.findFirst({
        where: { email: input.email, NOT: { id: userId } },
        select: { id: true },
      });
      if (taken) {
        throw new AppError(ErrorCode.CONFLICT, 'That email is used by another account', {
          fields: ['email'],
        });
      }
    }

    await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { firstName: input.firstName, email: input.email },
      });
      if (input.alsoBusiness) await addSignup(tx, user, 'merchant_owner');
      await tx.waitlistProfile.update({
        where: { userId },
        data: {
          barangayCode: input.barangayCode,
          outsideCity: input.barangayCode ? null : input.outsideCity,
          businessName: business ? input.businessName : null,
          businessType: business ? input.businessType : null,
          detailsCompletedAt: new Date(),
        },
      });
      // Consents are append-only: a row only when the choice is new or changes.
      const had = await tx.consent.findFirst({
        where: { userId, purpose: 'marketing' },
        orderBy: { createdAt: 'desc' },
        select: { granted: true },
      });
      if (!had || had.granted !== input.news) {
        await tx.consent.create({
          data: {
            userId,
            purpose: 'marketing',
            granted: input.news,
            textVersion: WAITLIST_CONSENT_VERSION,
          },
        });
      }
    });
    return me(userId);
  }

  return { requestCode, verify, me, saveDetails, setNews, deleteMe };
}
