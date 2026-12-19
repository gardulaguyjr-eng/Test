import { describe, expect, it } from 'vitest';
import { auditChainKey, computeAuditHash, scrubAuditValue } from './audit.js';
import { canonicalJson } from './canonical.js';
import { buildDatabaseUrl } from './client.js';

const entry = {
  chain: 't1:cloud', seq: 1n, tenantId: 't1', source: 'cloud', locationId: null, actorUserId: 'u1',
  actorEmployeeId: null, approvedByEmployeeId: null, deviceId: null, action: 'user.created', resourceType: 'user',
  resourceId: 'u2', before: null, after: { email: 'a@example.com' }, reason: null,
  occurredAt: new Date('2026-12-19T10:00:00.000Z'), ip: '192.0.2.0', correlationId: 'c1', prevHash: null,
};

describe('[AUD-003] Hash-Kette (rein rechnerisch)', () => {
  it('[AUD-003] kanonisches JSON ist unabhängig von der Schlüsselreihenfolge', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1n, c: null }] })).toBe(canonicalJson({ a: [2, { c: null, d: 1n }], b: 1 }));
    expect(canonicalJson({ a: undefined, t: new Date('2026-01-01T00:00:00Z') })).toBe('{"t":"2026-01-01T00:00:00.000Z"}');
  });

  it('[AUD-003] jede Änderung eines Feldes oder des Vorgängers ändert den Hash', () => {
    const h = computeAuditHash(entry);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(computeAuditHash({ ...entry })).toBe(h);
    expect(computeAuditHash({ ...entry, after: { email: 'b@example.com' } })).not.toBe(h);
    expect(computeAuditHash({ ...entry, prevHash: 'x' })).not.toBe(h);
    expect(computeAuditHash({ ...entry, seq: 2n })).not.toBe(h);
  });

  it('[AUD-003] Ketten sind je Mandant und Quelle getrennt', () => {
    expect(auditChainKey('t1')).toBe('t1:cloud');
    expect(auditChainKey(null)).toBe('platform:cloud');
    expect(auditChainKey('t1', 'bridge')).toBe('t1:bridge');
  });
});

describe('[SEC-012] keine Geheimnisse im Audit-Log', () => {
  it('[SEC-012] Passwörter, PINs, Tokens und Schlüssel werden ersetzt, auch verschachtelt', () => {
    expect(scrubAuditValue({ email: 'a@example.com', passwordHash: 'x', nested: [{ pin: '1234', refreshToken: 't' }], n: 1n })).toEqual({
      email: 'a@example.com', passwordHash: '[REDACTED]', nested: [{ pin: '[REDACTED]', refreshToken: '[REDACTED]' }], n: '1',
    });
  });
});

describe('[SEC-014] Datenbankrollen', () => {
  const env = { BOHO_APP_PASSWORD: 'p@ss/wort', POSTGRES_HOST: 'db', POSTGRES_PORT: '5433', BOHO_DB_NAME: 'boho' };
  it('[SEC-014] jede Rolle verbindet sich mit eigenem Benutzer; Passwort wird kodiert', () => {
    expect(buildDatabaseUrl('app', env)).toBe('postgresql://boho_app:p%40ss%2Fwort@db:5433/boho');
    expect(buildDatabaseUrl('app', env, 'boho_test_x')).toMatch(/\/boho_test_x$/);
  });
  it('[SEC-008] fehlendes Passwort bricht ab, ohne Werte zu nennen', () => {
    expect(() => buildDatabaseUrl('system', env)).toThrow('BOHO_SYSTEM_PASSWORD is not set');
  });
});
