import { describe, expect, it } from 'vitest';
import {
  SETTING_DEFINITIONS,
  createRoleRequestSchema,
  createTenantRequestSchema,
  createLocationRequestSchema,
  emailSchema,
  isSettingKey,
  loginRequestSchema,
  mfaVerifyRequestSchema,
} from './index.js';

describe('[SEC-006] Zod-Validierung', () => {
  it('[SEC-006] unbekannte Felder werden abgelehnt', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@example.com', password: 'x', admin: true }).success).toBe(false);
  });

  it('[SEC-006] E-Mail wird normalisiert und geprüft', () => {
    expect(emailSchema.parse('  Owner@Example.COM ')).toBe('owner@example.com');
    expect(emailSchema.safeParse('kein-email').success).toBe(false);
  });

  it('[SEC-006] MFA verlangt genau Code oder Wiederherstellungscode', () => {
    expect(mfaVerifyRequestSchema.safeParse({ challengeToken: 'x'.repeat(20), code: '123456' }).success).toBe(true);
    expect(mfaVerifyRequestSchema.safeParse({ challengeToken: 'x'.repeat(20) }).success).toBe(false);
    expect(mfaVerifyRequestSchema.safeParse({ challengeToken: 'x'.repeat(20), code: '123456', recoveryCode: 'A' }).success).toBe(false);
  });

  it('[DB-012] Rollennamen sind übersetzbar (fr/de/en Pflicht)', () => {
    const base = { key: 'SOMMELIER', requiresMfa: false, permissions: [] };
    expect(createRoleRequestSchema.safeParse({ ...base, name: { fr: 'Sommelier', de: 'Sommelier', en: 'Sommelier' } }).success).toBe(true);
    expect(createRoleRequestSchema.safeParse({ ...base, name: { fr: 'Sommelier' } }).success).toBe(false);
    expect(createRoleRequestSchema.safeParse({ ...base, key: 'lower', name: { fr: 'a', de: 'a', en: 'a' } }).success).toBe(false);
  });

  it('[GEN-002] Zeitzone und Tagesgrenze werden geprüft, Standard Europe/Luxembourg und 05:00', () => {
    expect(createLocationRequestSchema.parse({ name: 'Test' })).toEqual({ name: 'Test', timezone: 'Europe/Luxembourg', businessDayCutoff: '05:00' });
    expect(createLocationRequestSchema.safeParse({ name: 'Test', timezone: 'Mars/Base' }).success).toBe(false);
    expect(createLocationRequestSchema.safeParse({ name: 'Test', businessDayCutoff: '5:00' }).success).toBe(false);
  });

  it('[TEN-003] Mandant wird mit Standort angelegt; Slug-Regeln', () => {
    const ok = createTenantRequestSchema.safeParse({
      slug: 'demo-bistro', name: 'Demo', location: { name: 'Haupthaus' }, owner: { email: 'o@example.com', initialPassword: 'x' },
    });
    expect(ok.success).toBe(true);
    expect(createTenantRequestSchema.safeParse({ slug: '-x', name: 'D', location: { name: 'H' }, owner: { email: 'o@example.com', initialPassword: 'x' } }).success).toBe(false);
  });

  it('[GEN-004] nur registrierte Einstellungen mit Schema und Standardwert', () => {
    expect(isSettingKey('auth.posInactivitySeconds')).toBe(true);
    expect(isSettingKey('foo.bar')).toBe(false);
    for (const def of Object.values(SETTING_DEFINITIONS)) expect(def.schema.safeParse(def.default).success).toBe(true);
    expect(SETTING_DEFINITIONS['auth.posInactivitySeconds'].default).toBe(60);
    expect(SETTING_DEFINITIONS['auth.offlineSnapshotHours'].default).toBe(72);
  });
});
