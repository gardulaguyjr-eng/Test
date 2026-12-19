import { z } from 'zod';
import { emailSchema, localeSchema, passwordInputSchema, uuidSchema } from './common.js';

export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: passwordInputSchema,
  tenantSlug: z.string().trim().toLowerCase().max(63).optional(),
});

export const principalTypeSchema = z.enum(['user', 'employee', 'platform', 'device']);

export const sessionInfoSchema = z.object({
  principal: z.object({
    type: principalTypeSchema,
    id: uuidSchema,
    email: z.string().nullable(),
    displayName: z.string().nullable(),
    locale: localeSchema,
  }),
  tenant: z.object({ id: uuidSchema, slug: z.string(), name: z.string() }).nullable(),
  locationId: uuidSchema.nullable(),
  permissions: z.array(z.string()),
  mfaEnabled: z.boolean(),
});

export const loginResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('AUTHENTICATED'), session: sessionInfoSchema }),
  z.object({ status: z.literal('MFA_REQUIRED'), challengeToken: z.string() }),
  z.object({ status: z.literal('MFA_SETUP_REQUIRED'), challengeToken: z.string() }),
  z.object({
    status: z.literal('TENANT_SELECTION_REQUIRED'),
    tenants: z.array(z.object({ slug: z.string(), name: z.string() })),
  }),
]);

export const mfaVerifyRequestSchema = z
  .strictObject({
    challengeToken: z.string().min(10).max(2000),
    code: z.string().regex(/^\d{6}$/).optional(),
    recoveryCode: z.string().trim().max(20).optional(),
  })
  .refine((v) => (v.code === undefined) !== (v.recoveryCode === undefined), { message: 'code_or_recovery_code' });

export const mfaSetupRequestSchema = z.strictObject({ challengeToken: z.string().min(10).max(2000) });
export const mfaSetupResponseSchema = z.object({ secret: z.string(), otpauthUri: z.string() });
export const mfaActivateRequestSchema = z.strictObject({
  challengeToken: z.string().min(10).max(2000),
  code: z.string().regex(/^\d{6}$/),
});
export const mfaActivateResponseSchema = z.object({
  recoveryCodes: z.array(z.string()),
  session: sessionInfoSchema,
});

export const authenticatedResponseSchema = z.object({ status: z.literal('AUTHENTICATED'), session: sessionInfoSchema });

export const forgotPasswordRequestSchema = z.strictObject({ email: emailSchema });
export const resetPasswordRequestSchema = z.strictObject({
  token: z.string().min(20).max(200),
  newPassword: passwordInputSchema,
});
export const changePasswordRequestSchema = z.strictObject({
  currentPassword: passwordInputSchema,
  newPassword: passwordInputSchema,
});

export const sessionDtoSchema = z.object({
  id: uuidSchema,
  kind: z.enum(['WEB', 'EMPLOYEE', 'PLATFORM']),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
  userAgent: z.string().nullable(),
  ipTruncated: z.string().nullable(),
  current: z.boolean(),
});
export const sessionListSchema = z.object({ items: z.array(sessionDtoSchema) });

export const pinLoginRequestSchema = z.strictObject({ employeeId: uuidSchema, pin: z.string().max(12) });
export const pinLoginResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.int(),
  session: sessionInfoSchema,
});
export const pinChangeRequestSchema = z.strictObject({ currentPin: z.string().max(12), newPin: z.string().max(12) });
