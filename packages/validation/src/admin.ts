import { z } from 'zod';
import { isValidTimeZone } from '@boho/domain';
import { emailSchema, i18nTextSchema, localeSchema, passwordInputSchema, uuidSchema, versionSchema } from './common.js';


export const constraintsSchema = z.strictObject({
  maxDiscountBp: z.int().min(0).max(10_000).optional(),
  maxAmountCents: z.int().min(0).optional(),
  ownOnly: z.boolean().optional(),
  withinMinutes: z.int().min(0).max(24 * 60).optional(),
  currentBusinessDayOnly: z.boolean().optional(),
  currentContextOnly: z.boolean().optional(),
});

export const permissionGrantSchema = z.strictObject({
  key: z.string().max(64),
  constraints: constraintsSchema.optional(),
});

export const roleAssignmentSchema = z.strictObject({
  roleId: uuidSchema,
  locationId: uuidSchema.nullable(),
});

// --- Standorte ---------------------------------------------------------------
export const cutoffSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const timezoneSchema = z.string().max(64).refine(isValidTimeZone, { message: 'invalid_timezone' });

export const createLocationRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  timezone: timezoneSchema.default('Europe/Luxembourg'),
  businessDayCutoff: cutoffSchema.default('05:00'),
});
export const locationDtoSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  timezone: z.string(),
  businessDayCutoff: z.string(),
  version: z.int(),
});
export const locationListSchema = z.object({ items: z.array(locationDtoSchema) });

// --- Rollen ------------------------------------------------------------------
export const roleKeySchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/);
export const createRoleRequestSchema = z.strictObject({
  key: roleKeySchema,
  name: i18nTextSchema,
  requiresMfa: z.boolean().default(false),
  permissions: z.array(permissionGrantSchema).max(200),
});
export const updateEmployeeRequestSchema = z.strictObject({
  version: versionSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
});

export const updateRoleRequestSchema = z.strictObject({
  version: versionSchema,
  name: i18nTextSchema.optional(),
  requiresMfa: z.boolean().optional(),
  permissions: z.array(permissionGrantSchema).max(200).optional(),
});
export const roleDtoSchema = z.object({
  id: uuidSchema,
  key: z.string(),
  name: i18nTextSchema,
  isSystem: z.boolean(),
  requiresMfa: z.boolean(),
  permissions: z.array(z.object({ key: z.string(), constraints: constraintsSchema.nullable() })),
  version: z.int(),
});
export const roleListSchema = z.object({ items: z.array(roleDtoSchema) });
export const permissionCatalogSchema = z.object({
  items: z.array(z.object({ key: z.string(), platform: z.boolean() })),
});

// --- Benutzer ----------------------------------------------------------------
export const userStatusSchema = z.enum(['ACTIVE', 'DISABLED']);
export const createUserRequestSchema = z.strictObject({
  email: emailSchema,
  initialPassword: passwordInputSchema,
  locale: localeSchema.default('fr'),
  roleAssignments: z.array(roleAssignmentSchema).max(50),
});
/** version = Version der Mitgliedschaft; active sperrt/entsperrt den Zugang zu diesem Mandanten. */
export const updateUserRequestSchema = z.strictObject({
  version: versionSchema,
  active: z.boolean().optional(),
  locale: localeSchema.optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});
export const setRolesRequestSchema = z.strictObject({ roleAssignments: z.array(roleAssignmentSchema).max(50) });
export const userDtoSchema = z.object({
  id: uuidSchema,
  membershipId: uuidSchema,
  email: z.string(),
  status: userStatusSchema,
  membershipActive: z.boolean(),
  membershipExpiresAt: z.iso.datetime().nullable(),
  locale: localeSchema,
  mfaEnabled: z.boolean(),
  lockedUntil: z.iso.datetime().nullable(),
  roleAssignments: z.array(z.object({ roleId: uuidSchema, roleKey: z.string(), locationId: uuidSchema.nullable() })),
  version: z.int(),
});
export const userListSchema = z.object({ items: z.array(userDtoSchema) });

// --- Mitarbeiter (POS-PIN) ---------------------------------------------------
export const createEmployeeRequestSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(80),
  pin: z.string().max(12),
  membershipId: uuidSchema.nullable().default(null),
  roleAssignments: z.array(roleAssignmentSchema).max(50),
});
export const setPinRequestSchema = z.strictObject({ pin: z.string().max(12) });
export const employeeDtoSchema = z.object({
  id: uuidSchema,
  displayName: z.string(),
  active: z.boolean(),
  membershipId: uuidSchema.nullable(),
  pinLockedUntil: z.iso.datetime().nullable(),
  roleAssignments: z.array(z.object({ roleId: uuidSchema, roleKey: z.string(), locationId: uuidSchema.nullable() })),
  version: z.int(),
});
export const employeeListSchema = z.object({ items: z.array(employeeDtoSchema) });

// --- Geräte ------------------------------------------------------------------
export const deviceTypeSchema = z.enum(['POS', 'KDS', 'BRIDGE']);
export const createPairingCodeRequestSchema = z.strictObject({
  locationId: uuidSchema,
  type: deviceTypeSchema,
  name: z.string().trim().min(1).max(80),
});
export const pairingCodeResponseSchema = z.object({ code: z.string(), expiresAt: z.iso.datetime() });
export const pairDeviceRequestSchema = z.strictObject({
  code: z.string().trim().max(20),
  publicKeyPem: z.string().max(2000),
  appVersion: z.string().max(40).optional(),
});
export const pairDeviceResponseSchema = z.object({ deviceId: uuidSchema, tenantId: uuidSchema, locationId: uuidSchema });
export const deviceTokenRequestSchema = z.strictObject({ deviceId: uuidSchema, assertion: z.string().max(4000) });
export const deviceTokenResponseSchema = z.object({ accessToken: z.string(), expiresIn: z.int() });
export const deviceDtoSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  type: deviceTypeSchema,
  name: z.string(),
  status: z.enum(['ACTIVE', 'REVOKED']),
  pairedAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
});
export const deviceListSchema = z.object({ items: z.array(deviceDtoSchema) });

// --- Audit -------------------------------------------------------------------
export const auditQuerySchema = z.strictObject({
  action: z.string().max(80).optional(),
  resourceType: z.string().max(80).optional(),
  actorUserId: uuidSchema.optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  beforeSeq: z.coerce.number().int().min(1).optional(),
});
export const auditEntryDtoSchema = z.object({
  id: uuidSchema,
  seq: z.int(),
  occurredAt: z.iso.datetime(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable(),
  actorUserId: uuidSchema.nullable(),
  actorEmployeeId: uuidSchema.nullable(),
  approvedByEmployeeId: uuidSchema.nullable(),
  deviceId: uuidSchema.nullable(),
  locationId: uuidSchema.nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  reason: z.string().nullable(),
  ip: z.string().nullable(),
  correlationId: z.string(),
  source: z.string(),
  hash: z.string(),
});
export const auditListSchema = z.object({ items: z.array(auditEntryDtoSchema) });
export const auditVerifyResponseSchema = z.object({
  ok: z.boolean(),
  checked: z.int(),
  firstBrokenSeq: z.int().nullable(),
});

// --- Einstellungen -----------------------------------------------------------
export const putSettingRequestSchema = z.strictObject({
  value: z.unknown(),
  locationId: uuidSchema.nullable().default(null),
  validFrom: z.iso.datetime().optional(),
});
export const settingDtoSchema = z.object({
  key: z.string(),
  locationId: uuidSchema.nullable(),
  value: z.unknown(),
  validFrom: z.iso.datetime(),
  isDefault: z.boolean(),
});
export const settingListSchema = z.object({ items: z.array(settingDtoSchema) });
export const settingKeyParamsSchema = z.strictObject({ key: z.string().regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/) });

// --- Plattform: Mandanten ----------------------------------------------------
export const tenantSlugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/);
export const createTenantRequestSchema = z.strictObject({
  slug: tenantSlugSchema,
  name: z.string().trim().min(1).max(120),
  legalName: z.string().trim().max(200).optional(),
  defaultLocale: localeSchema.default('fr'),
  location: createLocationRequestSchema,
  owner: z.strictObject({ email: emailSchema, initialPassword: passwordInputSchema }),
});
export const tenantDtoSchema = z.object({
  id: uuidSchema,
  slug: z.string(),
  name: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  defaultLocale: localeSchema,
  createdAt: z.iso.datetime(),
});
export const tenantListSchema = z.object({ items: z.array(tenantDtoSchema) });

// --- Health ------------------------------------------------------------------
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.record(z.string(), z.enum(['ok', 'fail'])),
  version: z.string(),
});
