import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDevice } from '@boho/test-utils';
import { ROUTES, routeKey, type RouteDef } from './common/endpoint.js';
import { Client, createHarness, PIN, type Harness } from './test/harness.js';

/**
 * TST-006: Für jeden geschützten Endpunkt automatisch
 *  (1) ohne Authentifizierung → 401, (2) ohne Permission bzw. falscher Prinzipal → 403,
 *  (3) ungültige Eingabe → 400, (4) Ressource eines fremden Mandanten → 404.
 * Die gültige Anfrage prüfen die fachlichen Tests (auth/devices/admin.int.test.ts).
 */
let h: Harness;
const clients: Partial<Record<'owner' | 'host' | 'platform' | 'device' | 'employee', Client>> = {};
const foreignIds: Record<string, string> = {};

beforeAll(async () => {
  h = await createHarness('boho_test_api_matrix');
  clients.owner = await h.login('owner@demo-bistro.example.com');
  clients.host = await h.login('host@demo-bistro.example.com');
  clients.platform = await h.login('platform@boho-demo.example.com');
  const A = h.seed.tenants['demo-bistro']!;
  const code = await clients.owner.post('/devices/pairing-codes', { locationId: A.locationId, type: 'POS', name: 'Matrix' });
  const dev = createTestDevice();
  const pair = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem });
  const tok = await h.client().post('/devices/token', { deviceId: pair.body.deviceId, assertion: await dev.assertion(pair.body.deviceId) });
  clients.device = h.client();
  clients.device.bearer = tok.body.accessToken;
  const alex = await h.db.system.employee.findFirstOrThrow({ where: { displayName: 'Alex Service' } });
  const pin = await clients.device.post('/auth/pin/login', { employeeId: alex.id, pin: PIN });
  clients.employee = h.client();
  clients.employee.bearer = pin.body.accessToken;
  // IDs aus dem fremden Mandanten
  const B = h.seed.tenants['demo-isolation']!;
  foreignIds.user = (await h.db.system.membership.findFirstOrThrow({ where: { tenantId: B.tenantId } })).userId;
  foreignIds.employee = (await h.db.system.employee.findFirstOrThrow({ where: { tenantId: B.tenantId } })).id;
  foreignIds.role = (await h.db.system.role.findFirstOrThrow({ where: { tenantId: B.tenantId, key: 'HOST' } })).id;
  const devB = await h.db.system.device.create({ data: { tenantId: B.tenantId, locationId: B.locationId, type: 'POS', name: 'Fremd', publicKeyPem: dev.publicKeyPem } });
  foreignIds.device = devB.id;
  // Sitzung einer anderen Person (Sitzungen gehören dem Benutzer, nicht dem Mandanten)
  foreignIds.session = (await h.db.system.session.findFirstOrThrow({ where: { user: { email: 'host@demo-bistro.example.com' } } })).id;
}, 120_000);

afterAll(async () => {
  await h?.close();
});

const protectedRoutes = () => ROUTES.filter((r) => r.auth !== 'public');

function concretePath(r: RouteDef, id = '0190a0a0-0000-7000-8000-000000000001') {
  return r.path.replace(':id', id).replace(':key', 'auth.posInactivitySeconds');
}

function authorized(r: RouteDef): Client {
  const a = r.auth as string[];
  if (a.includes('user')) return clients.owner!;
  if (a.includes('platform')) return clients.platform!;
  if (a.includes('employee')) return clients.employee!;
  return clients.device!;
}

/** Ein Prinzipal, der die Route nicht verwenden darf. */
function unauthorized(r: RouteDef): Client | null {
  const a = r.auth as string[];
  if (r.permission && a.includes('user')) return clients.host!;
  if (!a.includes('user')) return clients.host!;
  if (!a.includes('device')) return clients.device!;
  return null;
}

function call(c: Client, r: RouteDef, path: string, body?: unknown) {
  return r.method === 'get' ? c.get(path) : c.send(r.method, path, body ?? {});
}

describe('[TST-006] [PERM-006] [ARC-016] Endpunkt-Matrix', () => {
  it('[TST-006] die Matrix deckt alle geschützten Endpunkte ab', () => {
    expect(protectedRoutes().length).toBeGreaterThanOrEqual(30);
  });

  it('[TST-006] [AUTH-003] ohne Authentifizierung: 401', async () => {
    for (const r of protectedRoutes()) {
      const res = await call(h.client(), r, concretePath(r));
      expect(res.status, routeKey(r)).toBe(401);
    }
  });

  it('[TST-006] [PERM-006] [PERM-001] ohne Permission oder mit falschem Prinzipal: 403', async () => {
    for (const r of protectedRoutes()) {
      const c = unauthorized(r);
      if (!c) continue;
      const res = await call(c, r, concretePath(r));
      expect(res.status, `${routeKey(r)} ${JSON.stringify(res.body)}`).toBe(403);
    }
  });

  it('[TST-006] [SEC-006] ungültige Eingabe: 400', async () => {
    for (const r of protectedRoutes().filter((x) => x.body || x.params || x.query)) {
      const c = authorized(r);
      const path = r.params ? concretePath(r, 'keine-uuid').replace('auth.posInactivitySeconds', 'UNGÜLTIG') : concretePath(r);
      const res = r.query && !r.body && !r.params ? await c.get(`${path}?unbekannt=1`) : await call(c, r, path, { unerwartet: true });
      expect(res.status, `${routeKey(r)} ${JSON.stringify(res.body)}`).toBe(400);
      expect(res.body.error.code, routeKey(r)).toBe('VALIDATION_FAILED');
    }
  });

  it('[TST-006] [SEC-024] Ressource eines fremden Mandanten: 404', async () => {
    const bodies: Record<string, unknown> = {
      'PATCH /users/:id': { version: 1, locale: 'de' },
      'PUT /users/:id/roles': { roleAssignments: [] },
      'POST /users/:id/unlock': undefined,
      'PATCH /employees/:id': { version: 1, active: true },
      'PUT /employees/:id/pin': { pin: '258014' },
      'PUT /employees/:id/roles': { roleAssignments: [] },
      'PATCH /roles/:id': { version: 1, requiresMfa: false },
      'POST /devices/:id/revoke': undefined,
      'DELETE /auth/sessions/:id': undefined,
    };
    const idFor: Record<string, string> = {
      users: foreignIds.user!, employees: foreignIds.employee!, roles: foreignIds.role!, devices: foreignIds.device!, auth: foreignIds.session!,
    };
    const idRoutes = protectedRoutes().filter((r) => r.path.includes(':id'));
    expect(idRoutes.map(routeKey).sort()).toEqual(Object.keys(bodies).sort());
    for (const r of idRoutes) {
      const segment = r.path.split('/')[1]!;
      const c = authorized(r);
      const res = await call(c, r, concretePath(r, idFor[segment]), bodies[routeKey(r)]);
      expect(res.status, `${routeKey(r)} ${JSON.stringify(res.body)}`).toBe(404);
    }
  });
});
