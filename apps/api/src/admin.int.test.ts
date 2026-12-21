import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, createHarness, PASSWORD, type Harness } from './test/harness.js';

let h: Harness;
let owner: Client;
let manager: Client;
const A = () => h.seed.tenants['demo-bistro']!;
const B = () => h.seed.tenants['demo-isolation']!;

beforeAll(async () => {
  h = await createHarness('boho_test_api_admin');
  owner = await h.login('owner@demo-bistro.example.com');
  manager = await h.login('manager@demo-bistro.example.com');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[TEN-004] [PERM-003] Benutzerverwaltung', () => {
  it('[TEN-004] Liste enthält nur Benutzer des eigenen Mandanten, ohne Passwort-Hashes', async () => {
    const r = await owner.get('/users');
    expect(r.status).toBe(200);
    const emails = r.body.items.map((u: { email: string }) => u.email);
    expect(emails).toContain('host@demo-bistro.example.com');
    expect(emails).not.toContain('owner@demo-isolation.example.com');
    expect(JSON.stringify(r.body)).not.toMatch(/argon2|passwordHash|totpSecret/);
  });

  let newUserId = '';
  it('[PERM-003] [AUD-004] Benutzer mit Rolle je Standort anlegen; Audit mit Vorher/Nachher', async () => {
    const host = A().roleIds.HOST!;
    const r = await owner.post('/users', { email: 'neu@demo-bistro.example.com', initialPassword: 'Ein-sicheres-Startkennwort-1', locale: 'de', roleAssignments: [{ roleId: host, locationId: A().locationId }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.roleAssignments).toEqual([{ roleId: host, roleKey: 'HOST', locationId: A().locationId }]);
    newUserId = r.body.id;
    const dup = await owner.post('/users', { email: 'neu@demo-bistro.example.com', initialPassword: 'Ein-sicheres-Startkennwort-1', locale: 'de', roleAssignments: [] });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('USER_EMAIL_TAKEN');
    const weak = await owner.post('/users', { email: 'schwach@demo-bistro.example.com', initialPassword: 'kurz', locale: 'de', roleAssignments: [] });
    expect(weak.body.error.code).toBe('AUTH_PASSWORD_POLICY');
    const login = await h.client().post('/auth/login', { email: 'neu@demo-bistro.example.com', password: 'Ein-sicheres-Startkennwort-1' });
    expect(login.body.status).toBe('AUTHENTICATED');
  });

  it('[PERM-008] [SEC-025] keine Rechteausweitung: MANAGER darf keine OWNER-Rolle vergeben', async () => {
    const r = await manager.send('put', `/users/${newUserId}/roles`, { roleAssignments: [{ roleId: A().roleIds.OWNER!, locationId: null }] });
    expect(r.status).toBe(403);
    const r2 = await manager.post('/users', { email: 'boss@demo-bistro.example.com', initialPassword: 'Ein-sicheres-Startkennwort-1', locale: 'fr', roleAssignments: [{ roleId: A().roleIds.OWNER!, locationId: null }] });
    expect(r2.status).toBe(403);
  });

  it('[PERM-008] [SEC-017] Rollenänderung widerruft die Sitzungen des Benutzers und wird auditiert', async () => {
    const c = h.client();
    await c.post('/auth/login', { email: 'neu@demo-bistro.example.com', password: 'Ein-sicheres-Startkennwort-1' });
    expect((await c.get('/auth/me')).status).toBe(200);
    const r = await owner.send('put', `/users/${newUserId}/roles`, { roleAssignments: [{ roleId: A().roleIds.KITCHEN!, locationId: null }] });
    expect(r.status).toBe(200);
    expect(r.body.roleAssignments[0].roleKey).toBe('KITCHEN');
    expect((await c.get('/auth/me')).status).toBe(401);
    const audit = await owner.get('/audit-logs?action=user.roles.changed');
    expect(audit.body.items[0].before.roles[0].roleKey).toBe('HOST');
    expect(audit.body.items[0].after.roles[0].roleKey).toBe('KITCHEN');
  });

  it('[PERM-003] Rolle nur an einem Standort wirkt nur dort', async () => {
    const loc2 = await owner.post('/locations', { name: 'Terrasse Testville' });
    expect(loc2.status).toBe(201);
    const r = await owner.post('/users', { email: 'standort@demo-bistro.example.com', initialPassword: 'Ein-sicheres-Startkennwort-1', locale: 'fr', roleAssignments: [{ roleId: A().roleIds.ACCOUNTING!, locationId: loc2.body.id }] });
    expect(r.status).toBe(201);
    const c = h.client();
    await c.post('/auth/login', { email: 'standort@demo-bistro.example.com', password: 'Ein-sicheres-Startkennwort-1' });
    expect((await c.get('/audit-logs', { 'x-boho-location': loc2.body.id })).status).toBe(200);
    expect((await c.get('/audit-logs', { 'x-boho-location': A().locationId })).status).toBe(403);
    expect((await c.get('/audit-logs', { 'x-boho-location': B().locationId })).status).toBe(400);
  });

  it('[PERM-009] Mitgliedschaft mit Ablaufdatum und Deaktivierung sperren den Zugang', async () => {
    const list = await owner.get('/users');
    const u = list.body.items.find((x: { email: string }) => x.email === 'neu@demo-bistro.example.com');
    const exp = await owner.send('patch', `/users/${u.id}`, { version: u.version, expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(exp.status).toBe(200);
    expect((await h.client().post('/auth/login', { email: 'neu@demo-bistro.example.com', password: 'Ein-sicheres-Startkennwort-1' })).status).toBe(403);
    const stale = await owner.send('patch', `/users/${u.id}`, { version: u.version, active: false });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CONFLICT_VERSION');
  });

  it('[PERM-008] eigene Rollen und eigener Zugang sind nicht änderbar', async () => {
    const me = await owner.get('/auth/me');
    const r = await owner.send('put', `/users/${me.body.principal.id}/roles`, { roleAssignments: [] });
    expect(r.body.error.code).toBe('USER_CANNOT_MODIFY_SELF');
  });

  it('[SEC-024] Benutzer eines fremden Mandanten ist unsichtbar', async () => {
    const foreign = await h.db.system.user.findUniqueOrThrow({ where: { email: 'owner@demo-isolation.example.com' } });
    expect((await owner.post(`/users/${foreign.id}/unlock`)).status).toBe(404);
    expect((await owner.send('put', `/users/${foreign.id}/roles`, { roleAssignments: [] })).status).toBe(404);
  });
});

describe('[PERM-010] [PERM-004] Rollen', () => {
  it('[PERM-002] Systemrollen sind vorhanden und unveränderlich; SUPER_ADMIN existiert im Mandanten nicht', async () => {
    const r = await owner.get('/roles');
    const keys = r.body.items.map((x: { key: string }) => x.key);
    expect(keys).not.toContain('SUPER_ADMIN');
    expect(keys).toContain('OWNER');
    const svc = r.body.items.find((x: { key: string }) => x.key === 'SERVICE');
    expect(svc.name).toEqual({ fr: 'Service', de: 'Service', en: 'Service' });
    const upd = await owner.send('patch', `/roles/${svc.id}`, { version: svc.version, requiresMfa: true });
    expect(upd.body.error.code).toBe('ROLE_SYSTEM_IMMUTABLE');
  });

  it('[PERM-010] [PERM-004] eigene Rolle mit Einschränkungen anlegen und ändern', async () => {
    const r = await owner.post('/roles', {
      key: 'CHEF_DE_RANG', name: { fr: 'Chef de rang', de: 'Chef de Rang', en: 'Head waiter' }, requiresMfa: false,
      permissions: [{ key: 'order.create' }, { key: 'order.discount', constraints: { maxDiscountBp: 1500 } }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.permissions).toEqual([{ key: 'order.create', constraints: null }, { key: 'order.discount', constraints: { maxDiscountBp: 1500 } }]);
    expect((await owner.post('/roles', { ...{ key: 'CHEF_DE_RANG', name: { fr: 'a', de: 'a', en: 'a' }, permissions: [] } })).body.error.code).toBe('ROLE_KEY_TAKEN');
    const u = await owner.send('patch', `/roles/${r.body.id}`, { version: 1, permissions: [{ key: 'order.create' }] });
    expect(u.status).toBe(200);
    expect(u.body.version).toBe(2);
    expect((await owner.send('patch', `/roles/${r.body.id}`, { version: 1, requiresMfa: true })).status).toBe(409);
  });

  it('[PERM-001] unbekannte und Plattform-Permissions werden abgelehnt', async () => {
    const base = { name: { fr: 'x', de: 'x', en: 'x' }, requiresMfa: false };
    expect((await owner.post('/roles', { ...base, key: 'XX', permissions: [{ key: 'order.delete' }] })).body.error.code).toBe('ROLE_UNKNOWN_PERMISSION');
    expect((await owner.post('/roles', { ...base, key: 'YY', permissions: [{ key: 'tenant.manage' }] })).body.error.code).toBe('ROLE_PLATFORM_PERMISSION');
  });

  it('[PERM-001] Permission-Katalog ist abrufbar', async () => {
    const r = await owner.get('/permissions');
    expect(r.body.items.find((x: { key: string }) => x.key === 'tenant.manage').platform).toBe(true);
  });
});

describe('[STF-001] [STF-002] Mitarbeiter', () => {
  it('[STF-001] Mitarbeiter anlegen, deaktivieren; PIN-Richtlinie', async () => {
    const bad = await owner.post('/employees', { displayName: 'Neu', pin: '1111', roleAssignments: [] });
    expect(bad.body.error.code).toBe('AUTH_PIN_POLICY');
    const r = await owner.post('/employees', { displayName: 'Lou Service', pin: '258014', roleAssignments: [{ roleId: A().roleIds.SERVICE!, locationId: A().locationId }] });
    expect(r.status).toBe(201);
    expect(r.body.roleAssignments[0].roleKey).toBe('SERVICE');
    const off = await owner.send('patch', `/employees/${r.body.id}`, { version: r.body.version, active: false });
    expect(off.body.active).toBe(false);
    const roles = await owner.send('put', `/employees/${r.body.id}/roles`, { roleAssignments: [{ roleId: A().roleIds.BAR!, locationId: null }] });
    expect(roles.body.roleAssignments[0].roleKey).toBe('BAR');
    const list = await owner.get('/employees');
    expect(list.body.items.map((e: { displayName: string }) => e.displayName)).toContain('Lou Service');
    expect(JSON.stringify(list.body)).not.toContain('argon2');
  });

  it('[STF-001] Verknüpfung mit Benutzer eines fremden Mandanten ist unzulässig', async () => {
    const foreign = await h.db.system.membership.findFirstOrThrow({ where: { tenantId: B().tenantId } });
    const r = await owner.post('/employees', { displayName: 'Fremd', pin: '258014', membershipId: foreign.id, roleAssignments: [] });
    expect(r.body.error.code).toBe('EMPLOYEE_INVALID_MEMBERSHIP');
  });
});

describe('[GEN-004] [TEN-003] Standorte und Einstellungen', () => {
  it('[GEN-002] [GEN-003] Standort mit Zeitzone und Tagesgrenze', async () => {
    const bad = await owner.post('/locations', { name: 'X', timezone: 'Mond/Basis' });
    expect(bad.status).toBe(400);
    const list = await owner.get('/locations');
    expect(list.body.items[0].timezone).toBe('Europe/Luxembourg');
  });

  it('[GEN-004] Einstellungen werden versioniert, validiert und auditiert', async () => {
    const before = await owner.get('/settings');
    const inactivity = before.body.items.find((x: { key: string }) => x.key === 'auth.posInactivitySeconds');
    expect(inactivity).toMatchObject({ value: 60, isDefault: true });
    expect((await owner.send('put', '/settings/auth.posInactivitySeconds', { value: 5 })).body.error.code).toBe('SETTING_INVALID_VALUE');
    expect((await owner.send('put', '/settings/gibt.esNicht', { value: 1 })).body.error.code).toBe('SETTING_UNKNOWN_KEY');
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await owner.send('put', '/settings/auth.posInactivitySeconds', { value: 90 })).status).toBe(200);
    expect((await owner.send('put', '/settings/auth.posInactivitySeconds', { value: 120, validFrom: future })).status).toBe(200);
    const after = await owner.get('/settings');
    expect(after.body.items.find((x: { key: string }) => x.key === 'auth.posInactivitySeconds')).toMatchObject({ value: 90, isDefault: false });
    const versions = await h.db.system.setting.count({ where: { tenantId: A().tenantId, key: 'auth.posInactivitySeconds' } });
    expect(versions).toBe(2);
    const audit = await owner.get('/audit-logs?action=settings.changed');
    expect(audit.body.items.length).toBe(2);
  });

  it('[TEN-004] Einstellungen sind je Mandant getrennt', async () => {
    // ausgenommen der fiktive Aussteller aus dem Seed (Modul 3.4)
    const rows = await h.db.system.setting.count({ where: { tenantId: B().tenantId, key: { not: 'finance.issuer' } } });
    expect(rows).toBe(0);
  });
});

describe('[AUD-001] [AUD-003] [AUD-004] Audit-Log über die API', () => {
  it('[AUD-004] protokollpflichtige Aktionen sind vorhanden; Kette ist intakt', async () => {
    const r = await owner.get('/audit-logs?limit=200');
    const actions = new Set(r.body.items.map((i: { action: string }) => i.action));
    for (const a of ['auth.login.succeeded', 'auth.mfa.enabled', 'user.created', 'user.roles.changed', 'role.created', 'role.updated', 'employee.created', 'settings.changed', 'location.created']) {
      expect(actions.has(a), a).toBe(true);
    }
    const entry = r.body.items.find((i: { action: string; actorUserId?: string }) => i.action === 'user.created' && i.actorUserId);
    expect(entry).toMatchObject({ resourceType: 'user', ip: expect.stringMatching(/\.0$/), correlationId: expect.any(String) });
    const v = await owner.get('/audit-logs/verify');
    expect(v.body).toMatchObject({ ok: true, firstBrokenSeq: null });
  });

  it('[AUD-002] es gibt keinen Endpunkt zum Ändern oder Löschen von Audit-Einträgen', async () => {
    const entry = (await owner.get('/audit-logs?limit=1')).body.items[0];
    expect((await owner.send('delete', `/audit-logs/${entry.id}`)).status).toBe(404);
    expect((await owner.send('patch', `/audit-logs/${entry.id}`, { reason: 'x' })).status).toBe(404);
  });

  it('[AUD-001] ACCOUNTING sieht das Audit-Log, HOST nicht', async () => {
    const host = await h.login('host@demo-bistro.example.com');
    expect((await host.get('/audit-logs')).status).toBe(403);
  });
});

describe('[TEN-005] [PERM-002] Plattformverwaltung', () => {
  let platform: Client;
  beforeAll(async () => {
    platform = await h.login('platform@boho-demo.example.com');
  });

  it('[TEN-005] SUPER_ADMIN legt Mandanten an; Aktion ist auditiert', async () => {
    const r = await platform.post('/platform/tenants', {
      slug: 'neues-lokal', name: 'Neues Lokal', location: { name: 'Haupthaus' },
      owner: { email: 'inhaber@neues-lokal.example.com', initialPassword: 'Ein-sicheres-Startkennwort-9' },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await platform.post('/platform/tenants', { slug: 'neues-lokal', name: 'x', location: { name: 'y' }, owner: { email: 'a@example.com', initialPassword: 'Ein-sicheres-Startkennwort-9' } })).body.error.code).toBe('TENANT_SLUG_TAKEN');
    const list = await platform.get('/platform/tenants');
    expect(list.body.items.map((t: { slug: string }) => t.slug)).toContain('neues-lokal');
    const audit = await h.db.system.auditLog.findFirst({ where: { tenantId: null, action: 'tenant.created' } });
    expect(audit).not.toBeNull();
    const ownerLogin = await h.client().post('/auth/login', { email: 'inhaber@neues-lokal.example.com', password: 'Ein-sicheres-Startkennwort-9' });
    expect(ownerLogin.body.status).toBe('MFA_SETUP_REQUIRED');
  });

  it('[PERM-002] SUPER_ADMIN hat keinen Zugriff auf Mandantendaten', async () => {
    expect((await platform.get('/users')).status).toBe(403);
    expect((await platform.get('/audit-logs')).status).toBe(403);
    expect((await platform.get('/employees')).status).toBe(403);
  });

  it('[TEN-005] Mandantenbenutzer haben keinen Zugriff auf die Plattformverwaltung', async () => {
    expect((await owner.get('/platform/tenants')).status).toBe(403);
  });

  it('[AUTH-006] Plattformanmeldung verlangt immer 2FA', async () => {
    const r = await h.client().post('/auth/login', { email: 'platform@boho-demo.example.com', password: PASSWORD });
    expect(r.body.status).toBe('MFA_REQUIRED');
  });
});
