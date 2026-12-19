import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditChainKey } from '@boho/database';
import { createHarness, freshTotp, PASSWORD, type Harness } from './test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness('boho_test_api_auth');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

const HOST = 'host@demo-bistro.example.com';
const OWNER = 'owner@demo-bistro.example.com';
const COMPTA = 'compta@demo-bistro.example.com';

async function auditActions(tenantSlug: string | null): Promise<string[]> {
  const tenantId = tenantSlug ? h.seed.tenants[tenantSlug]!.tenantId : null;
  const rows = await h.db.system.auditLog.findMany({ where: { chain: auditChainKey(tenantId) }, orderBy: { seq: 'asc' }, select: { action: true } });
  return rows.map((r) => r.action);
}

describe('[AUTH-001] [AUTH-005] Anmeldung', () => {
  it('[AUTH-005] Tokens nur in HttpOnly-/SameSite=Strict-Cookies, nie im Body', async () => {
    const c = h.client();
    const res = await c.post('/auth/login', { email: HOST, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('AUTHENTICATED');
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // kein JWT im Body
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const at = cookies.find((x) => x.startsWith('boho_at='))!;
    const rt = cookies.find((x) => x.startsWith('boho_rt='))!;
    expect(at).toMatch(/HttpOnly/);
    expect(at).toMatch(/SameSite=Strict/);
    expect(rt).toMatch(/HttpOnly/);
    expect(rt).toMatch(/Path=\/api\/v1\/auth/);
    expect(res.body.session.tenant.slug).toBe('demo-bistro');
    expect(res.body.session.permissions).toContain('reservation.view');
  });

  it('[AUTH-003] Access Token gilt höchstens 15 Minuten', async () => {
    const res = await h.client().post('/auth/login', { email: HOST, password: PASSWORD });
    const at = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((x) => x.startsWith('boho_at='))!;
    expect(Number(/Max-Age=(\d+)/.exec(at)![1])).toBeLessThanOrEqual(900);
    const token = /^boho_at=([^;]+)/.exec(at)![1]!;
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(900);
  });

  it('[AUTH-010] [AUTH-017] falsches Passwort und unbekanntes Konto liefern denselben Fehler und werden auditiert', async () => {
    const a = await h.client().post('/auth/login', { email: HOST, password: 'falsch-falsch-falsch' });
    const b = await h.client().post('/auth/login', { email: 'niemand@example.com', password: 'falsch-falsch-falsch' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(b.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(await auditActions(null)).toContain('auth.login.failed');
  });

  it('[SEC-006] unbekannte Felder und ungültige E-Mail werden abgelehnt', async () => {
    const r = await h.client().post('/auth/login', { email: HOST, password: 'x', role: 'OWNER' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    expect((await h.client().post('/auth/login', { email: 'kein', password: 'x' })).status).toBe(400);
  });

  it('[AUTH-008] [AUTH-017] Sperre nach 5 Fehlversuchen, Entsperren durch berechtigte Person', async () => {
    const c = h.client();
    for (let i = 0; i < 5; i++) {
      const r = await c.post('/auth/login', { email: COMPTA, password: `falsch-${i}-xxxxxxxx` });
      expect(r.status).toBe(401);
    }
    const locked = await c.post('/auth/login', { email: COMPTA, password: PASSWORD });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('AUTH_ACCOUNT_LOCKED');
    // Während der Sperre verlängern weitere Fehlversuche die Sperre nicht
    const u1 = await h.db.system.user.findUniqueOrThrow({ where: { email: COMPTA } });
    await c.post('/auth/login', { email: COMPTA, password: 'noch-falscher-123' });
    const u2 = await h.db.system.user.findUniqueOrThrow({ where: { email: COMPTA } });
    expect(u2.lockedUntil?.getTime()).toBe(u1.lockedUntil?.getTime());
    const actions = await auditActions(null);
    expect(actions).toContain('auth.account.locked');

    const owner = await h.login(OWNER);
    const unlock = await owner.post(`/users/${u1.id}/unlock`);
    expect(unlock.status).toBe(200);
    expect(unlock.body.lockedUntil).toBeNull();
    expect((await h.client().post('/auth/login', { email: COMPTA, password: PASSWORD })).status).toBe(200);
    expect(await auditActions('demo-bistro')).toContain('auth.account.unlocked');
  });

  it('[AUTH-009] Rate Limit je Konto beim Passwort-Zurücksetzen', async () => {
    const c = h.client();
    for (let i = 0; i < 3; i++) expect((await c.post('/auth/password/forgot', { email: 'limit@example.com' })).status).toBe(202);
    const r = await h.client().post('/auth/password/forgot', { email: 'limit@example.com' });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    expect(r.headers['retry-after']).toBeDefined();
  });

  it('[AUTH-009] Rate Limit je IP bei der Anmeldung', async () => {
    const c = h.client();
    let last = 0;
    for (let i = 0; i < 32; i++) last = (await c.post('/auth/login', { email: `x${i}@example.com`, password: 'yyyyyyyyyyyy' })).status;
    expect(last).toBe(429);
  });
});

describe('[AUTH-006] [AUTH-007] Zwei-Faktor-Anmeldung', () => {
  const MANAGER = 'manager@demo-bistro.example.com';
  let recovery: string[] = [];

  it('[AUTH-006] MANAGER muss 2FA einrichten, bevor eine Sitzung entsteht', async () => {
    const c = h.client();
    const res = await c.post('/auth/login', { email: MANAGER, password: PASSWORD });
    expect(res.body.status).toBe('MFA_SETUP_REQUIRED');
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).some((x) => x.startsWith('boho_at='))).toBe(false);
    expect((await c.get('/auth/me')).status).toBe(401);
    const setup = await c.post('/auth/mfa/setup', { challengeToken: res.body.challengeToken });
    expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    const wrong = await c.post('/auth/mfa/activate', { challengeToken: res.body.challengeToken, code: '000000' });
    expect(wrong.status).toBe(401);
    const act = await c.post('/auth/mfa/activate', { challengeToken: res.body.challengeToken, code: await freshTotp(setup.body.secret) });
    expect(act.status).toBe(200);
    expect(act.body.recoveryCodes).toHaveLength(10);
    recovery = act.body.recoveryCodes;
    h.totpSecrets.set(MANAGER, setup.body.secret);
    expect((await c.get('/auth/me')).status).toBe(200);
    // Challenge ist einmalig
    const replay = await h.client().post('/auth/mfa/activate', { challengeToken: res.body.challengeToken, code: await freshTotp(setup.body.secret) });
    expect(replay.status).toBe(409); // 2FA bereits aktiv
  });

  it('[AUTH-006] [SEC-009] TOTP-Geheimnis ist verschlüsselt gespeichert', async () => {
    const u = await h.db.system.user.findUniqueOrThrow({ where: { email: MANAGER } });
    expect(u.totpSecretEnc).toMatch(/^v1:/);
    expect(u.totpSecretEnc).not.toContain(h.totpSecrets.get(MANAGER));
  });

  it('[AUTH-006] Anmeldung verlangt danach den Code; derselbe Code ist nicht wiederverwendbar', async () => {
    const c = h.client();
    const res = await c.post('/auth/login', { email: MANAGER, password: PASSWORD });
    expect(res.body.status).toBe('MFA_REQUIRED');
    const code = await freshTotp(h.totpSecrets.get(MANAGER)!);
    expect((await c.post('/auth/mfa/verify', { challengeToken: res.body.challengeToken, code })).status).toBe(200);
    const c2 = h.client();
    const res2 = await c2.post('/auth/login', { email: MANAGER, password: PASSWORD });
    expect((await c2.post('/auth/mfa/verify', { challengeToken: res2.body.challengeToken, code })).status).toBe(401);
  });

  it('[AUTH-007] Wiederherstellungscode funktioniert genau einmal und ist nur als Hash gespeichert', async () => {
    const stored = await h.db.system.recoveryCode.findMany({ where: { user: { email: MANAGER } } });
    expect(stored).toHaveLength(10);
    for (const s of stored) expect(s.codeHash).toMatch(/^\$argon2id\$/);
    const c = h.client();
    const r1 = await c.post('/auth/login', { email: MANAGER, password: PASSWORD });
    const v1 = await c.post('/auth/mfa/verify', { challengeToken: r1.body.challengeToken, recoveryCode: recovery[0]!.toLowerCase() });
    expect(v1.status, JSON.stringify(v1.body)).toBe(200);
    const c2 = h.client();
    const r2 = await c2.post('/auth/login', { email: MANAGER, password: PASSWORD });
    expect((await c2.post('/auth/mfa/verify', { challengeToken: r2.body.challengeToken, recoveryCode: recovery[0] })).status).toBe(401);
  });

  it('[AUTH-006] abgelaufene oder fremde Challenge wird abgelehnt', async () => {
    const r = await h.client().post('/auth/mfa/verify', { challengeToken: 'eyJhbGciOiJIUzI1NiJ9.e30.invalid', code: '123456' });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('AUTH_CHALLENGE_INVALID');
  });
});

describe('[AUTH-004] [SEC-005] Refresh-Token und CSRF', () => {
  it('[AUTH-004] Rotation: neues Token funktioniert, Wiederverwendung widerruft die Familie', async () => {
    const c = h.client();
    const login = await c.post('/auth/login', { email: HOST, password: PASSWORD });
    const oldRt = /boho_rt=([^;]+)/.exec(([] as string[]).concat(login.headers['set-cookie'] ?? []).join(';'))![1]!;
    const r1 = await c.post('/auth/refresh');
    expect(r1.status).toBe(200);
    // Angreifer spielt das alte Token ein
    const attacker = h.client();
    const reuse = await attacker.agent
      .post('/api/v1/auth/refresh')
      .set('x-forwarded-for', attacker.ip)
      .set('cookie', `boho_rt=${oldRt}; boho_csrf=x`)
      .set('x-csrf-token', 'x');
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('AUTH_REFRESH_INVALID');
    // Die gesamte Sitzung ist widerrufen, auch für den legitimen Client
    const me = await c.get('/auth/me');
    expect(me.status).toBe(401);
    expect((await c.post('/auth/refresh')).status).toBe(401);
    const tenantActions = await auditActions('demo-bistro');
    expect(tenantActions).toContain('auth.refresh.reuse_detected');
  });

  it('[SEC-005] zustandsändernde Anfrage ohne CSRF-Token wird abgelehnt', async () => {
    const c = await h.login(HOST);
    const r = await c.post('/auth/logout', undefined, { csrf: false });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('CSRF_INVALID');
    expect((await c.post('/auth/refresh', undefined, { csrf: false })).status).toBe(403);
  });

  it('[AUTH-015] [AUTH-017] Abmelden widerruft die Sitzung', async () => {
    const c = await h.login(HOST);
    expect((await c.post('/auth/logout')).status).toBe(204);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect(await auditActions('demo-bistro')).toContain('auth.logout');
  });
});

describe('[AUTH-015] Sitzungsübersicht', () => {
  it('[AUTH-015] eigene Sitzungen auflisten, einzeln und alle widerrufen', async () => {
    const a = await h.login(HOST);
    const b = await h.login(HOST);
    const list = await a.get('/auth/sessions');
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBeGreaterThanOrEqual(2);
    expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const other = list.body.items.find((s: { current: boolean }) => !s.current);
    expect((await a.send('delete', `/auth/sessions/${other.id}`)).status).toBe(204);
    // fremde Sitzung kann nicht widerrufen werden
    const foreign = await h.db.system.session.findFirstOrThrow({ where: { user: { email: OWNER } } });
    expect((await a.send('delete', `/auth/sessions/${foreign.id}`)).status).toBe(404);
    expect((await a.post('/auth/logout-all')).status).toBe(204);
    expect((await a.get('/auth/me')).status).toBe(401);
    expect((await b.get('/auth/me')).status).toBe(401);
  });
});

describe('[AUTH-002] [AUTH-010] Passwort', () => {
  it('[AUTH-002] Passwortrichtlinie beim Ändern; Änderung meldet andere Sitzungen ab (SEC-017)', async () => {
    const a = await h.login('host@demo-bistro.example.com');
    const b = await h.login('host@demo-bistro.example.com');
    const weak = await a.post('/auth/password/change', { currentPassword: PASSWORD, newPassword: 'password1234' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('AUTH_PASSWORD_POLICY');
    const ok = await a.post('/auth/password/change', { currentPassword: PASSWORD, newPassword: 'Ein-neues-langes-Kennwort-42' });
    expect(ok.status).toBe(200);
    expect((await a.get('/auth/me')).status).toBe(200);
    expect((await b.get('/auth/me')).status).toBe(401);
    // zurücksetzen für andere Tests
    expect((await a.post('/auth/password/change', { currentPassword: 'Ein-neues-langes-Kennwort-42', newPassword: PASSWORD })).status).toBe(200);
  });

  it('[AUTH-010] Zurücksetzen: einmaliger Link, keine Auskunft über Konten', async () => {
    h.notifications.clear();
    expect((await h.client().post('/auth/password/forgot', { email: 'unbekannt@example.com' })).status).toBe(202);
    expect(h.notifications.sent).toHaveLength(0);
    expect((await h.client().post('/auth/password/forgot', { email: 'compta@demo-bistro.example.com' })).status).toBe(202);
    expect(h.notifications.sent).toHaveLength(1);
    const token = h.notifications.sent[0]!.variables.token!;
    const stored = await h.db.system.passwordResetToken.findFirstOrThrow({ where: { usedAt: null, user: { email: COMPTA } } });
    expect(stored.tokenHash).not.toBe(token);
    expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBeLessThanOrEqual(30 * 60_000 + 1000);
    const reset = await h.client().post('/auth/password/reset', { token, newPassword: 'Zurueckgesetzt-Passwort-77' });
    expect(reset.status).toBe(204);
    expect((await h.client().post('/auth/password/reset', { token, newPassword: 'Nochmal-Zuruecksetzen-88' })).status).toBe(400);
    expect((await h.client().post('/auth/login', { email: COMPTA, password: 'Zurueckgesetzt-Passwort-77' })).status).toBe(200);
  });
});

describe('[SEC-004] [ARC-017] Header und Fehlerformat', () => {
  it('[SEC-004] Security-Header gesetzt', async () => {
    const r = await h.client().get('/health/live');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['permissions-policy']).toContain('camera=()');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('[ARC-017] Korrelations-ID wird übernommen und in Fehlern zurückgegeben', async () => {
    const c = h.client();
    const r = await c.agent.get('/api/v1/auth/me').set('x-correlation-id', 'test-corr-12345');
    expect(r.headers['x-correlation-id']).toBe('test-corr-12345');
    expect(r.body).toEqual({ error: { code: 'UNAUTHENTICATED' }, correlationId: 'test-corr-12345' });
  });

  it('[ARC-017] [I18N-003] unbekannte Route liefert nur einen Code', async () => {
    const r = await h.client().get('/gibt-es-nicht');
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });

  it('[MON-001] [MON-002] [MON-003] Readiness prüft Datenbank, Redis und Worker', async () => {
    const r = await h.client().get('/health/ready');
    expect(r.status).toBe(200);
    expect(r.body.checks.database).toBe('ok');
    expect(r.body.checks.redis).toBe('ok');
    expect(['ok', 'fail']).toContain(r.body.checks.worker);
  });
});
