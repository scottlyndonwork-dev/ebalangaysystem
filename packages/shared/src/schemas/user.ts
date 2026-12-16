import { z } from 'zod';
import { userRoleSchema } from '../enums.js';
import { idSchema, localeSchema, phPhoneSchema, timestampSchema, urlSchema } from './common.js';

export const userSchema = z.object({
  id: idSchema,
  phone: phPhoneSchema,
  email: z.email().nullable(),
  /** Empty until the user completes their profile after their first OTP sign-in. */
  firstName: z.string().max(80),
  lastName: z.string().max(80),
  avatarUrl: urlSchema.nullable(),
  roles: z.array(userRoleSchema).min(1),
  locale: localeSchema,
  createdAt: timestampSchema,
});
export type User = z.infer<typeof userSchema>;

export const updateProfileInputSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().max(80),
    email: z.email().nullable(),
    locale: localeSchema,
    avatarFileKey: z.string().max(512).nullable(),
  })
  .partial();
/** PATCH /v1/me */
export const updateMeInputSchema = updateProfileInputSchema
  .pick({ firstName: true, lastName: true, locale: true })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateMeInput = z.infer<typeof updateMeInputSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;
