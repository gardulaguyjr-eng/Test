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
const clients: Partial<Record<'owner' | 'host' | 'compta' | 'platform' | 'device' | 'employee', Client>> = {};
const foreignIds: Record<string, string> = {};

beforeAll(async () => {
  h = await createHarness('boho_test_api_matrix');
  clients.owner = await h.login('owner@demo-bistro.example.com');
  clients.host = await h.login('host@demo-bistro.example.com');
  // Buchhaltung: für Routen, die der Host bedienen darf (Gutschein prüfen)
  clients.compta = await h.login('compta@demo-bistro.example.com');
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
  // Katalog-IDs des fremden Mandanten (minimaler Seed-Katalog)
  const cb = B.catalog!;
  const first = (o: Record<string, string>) => Object.values(o)[0]!;
  Object.assign(foreignIds, {
    taxClass: first(cb.taxClassIds), category: first(cb.categoryIds), course: first(cb.courseIds), label: first(cb.labelIds),
    modifierGroup: first(cb.modifierGroupIds), product: first(cb.productIds), priceList: first(cb.priceListIds), posLayout: cb.posLayoutId,
  });
  foreignIds.register = B.finance!.registerId;
  const fb = B.floor!;
  Object.assign(foreignIds, {
    area: first(fb.areaIds), table: first(fb.tableIds), combination: first(fb.combinationIds), station: first(fb.stationIds), printer: first(fb.printerIds),
  });
  // Datei und Importlauf des fremden Mandanten (SEC-011, GEN-008)
  await h.db.app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${B.tenantId}, true)`;
    foreignIds.file = (await tx.storedFile.create({ data: { tenantId: B.tenantId, purpose: 'PRODUCT_IMAGE', status: 'CLEAN', mimeType: 'image/png', sizeBytes: 1, sha256: 'a'.repeat(64), storageKey: `${B.tenantId}/x.png`, scanEngine: 'test' } })).id;
    foreignIds.syncConflict = (await tx.syncConflict.create({ data: { tenantId: B.tenantId, locationId: B.locationId, kind: 'JOURNAL_DIVERGED', stream: 'journal', atSeq: 1, details: {} } })).id;
    foreignIds.invoice = (await tx.invoice.create({
      data: { id: '01900000-0000-7000-8000-00000000f001', tenantId: B.tenantId, locationId: B.locationId, type: 'RECEIPT', training: true, businessDate: new Date('2026-12-21T00:00:00Z'), totalGrossCents: 0, totalNetCents: 0, totalTaxCents: 0, tipCents: 0, hash: 'c'.repeat(64), snapshot: {}, locationSeq: 1, issuedAt: new Date() },
    })).id;
    foreignIds.voucher = (await tx.voucher.create({ data: { tenantId: B.tenantId, codeHash: 'e'.repeat(64), codeEnc: 'v1:x', codeLast4: 'WXYZ', kind: 'FIXED', purpose: 'MULTI', source: 'IMPORT' } })).id;
    foreignIds.deposit = (await tx.deposit.create({ data: { tenantId: B.tenantId, reference: 'AZ-2222-2222', requiredCents: 100, guestName: 'Fremd', createKey: '0190a0a0-0000-7000-8000-0000000000d0' } })).id;
    foreignIds.customer = (await tx.businessCustomer.create({ data: { tenantId: B.tenantId, name: 'Fremd SA', addressLines: ['1, rue Fremd'] } })).id;
    foreignIds.importRun = (await tx.importRun.create({ data: { tenantId: B.tenantId, kind: 'CATALOG_PRODUCTS', format: 'csv', sourceSha256: 'b'.repeat(64), rowCount: 0, status: 'PREVIEWED', summary: {}, planHash: 'x' } })).id;
  });
  foreignIds.taxRate = (await h.db.app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${B.tenantId}, true)`;
    return tx.taxRate.findFirstOrThrow({ where: { taxClassId: foreignIds.taxClass } });
  })).id;
}, 120_000);

afterAll(async () => {
  await h?.close();
});

const protectedRoutes = () => ROUTES.filter((r) => r.auth !== 'public');

function concretePath(r: RouteDef, id = '0190a0a0-0000-7000-8000-000000000001') {
  return r.path.replace(':id', id).replace(':key', 'auth.posInactivitySeconds').replace(':resourceType', 'product');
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
  if (r.permission && a.includes('user')) {
    if (routeKey(r) === 'POST /vouchers/lookup') return clients.compta!;
    // alle Rollen des Testrestaurants dürfen Anzahlungen verwalten; Plattform-Benutzer ohne Mitgliedschaft nicht
    if (r.permission === 'deposit.manage') return clients.platform!;
    return clients.host!;
  }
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
    for (const r of protectedRoutes().filter((x) => x.body || x.params || x.query || x.rawBody)) {
      const c = authorized(r);
      const path = r.params ? concretePath(r, 'keine-uuid').replace('auth.posInactivitySeconds', 'UNGÜLTIG') : concretePath(r);
      const res = r.rawBody
        ? await c.upload(`${path}?unbekannt=1`, Buffer.from('x'))
        : r.query && !r.body && !r.params ? await c.get(`${path}?unbekannt=1`) : await call(c, r, path, { unerwartet: true });
      expect(res.status, `${routeKey(r)} ${JSON.stringify(res.body)}`).toBe(400);
      expect(res.body.error.code, routeKey(r)).toBe('VALIDATION_FAILED');
    }
  });

  it('[TST-006] [SEC-024] Ressource eines fremden Mandanten: 404', async () => {
    const A = h.seed.tenants['demo-bistro']!;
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
      'PATCH /tax/classes/:id': { version: 1 },
      'POST /tax/classes/:id/rates': { saleContext: 'ANY', rateBp: 100, validFrom: '2030-01-01' },
      'POST /tax/rates/:id/archive': undefined,
      'PATCH /catalog/categories/:id': { version: 1 },
      'PATCH /catalog/courses/:id': { version: 1 },
      'PATCH /catalog/labels/:id': { version: 1 },
      'PATCH /catalog/modifier-groups/:id': { version: 1 },
      'GET /catalog/products/:id': undefined,
      'PATCH /catalog/products/:id': { version: 1 },
      'PUT /catalog/products/:id/sold-out': { locationId: A.locationId, soldOut: true },
      'PATCH /catalog/price-lists/:id': { version: 1 },
      'GET /catalog/price-lists/:id/items': undefined,
      'PUT /catalog/price-lists/:id/items': { version: 1, items: [] },
      'PATCH /catalog/pos-layouts/:id': { version: 1 },
      'PATCH /floor/areas/:id': { version: 1 },
      'PUT /floor/areas/:id/layout': { tables: [{ id: '00000000-0000-4000-8000-000000000000', version: 1, x: 0, y: 0, width: 80, height: 80, rotation: 0 }] },
      'PATCH /floor/tables/:id': { version: 1 },
      'PATCH /floor/combinations/:id': { version: 1 },
      'PATCH /stations/:id': { version: 1 },
      'PUT /stations/:id/routes': { version: 1, routes: [] },
      'PATCH /printers/:id': { version: 1 },
      'GET /printers/:id/test-page': undefined,
      'GET /files/:id': undefined,
      'GET /files/:id/content': undefined,
      'PATCH /files/:id': { version: 1, archived: true },
      'GET /catalog/imports/:id': undefined,
      'POST /catalog/imports/:id/apply': { version: 1 },
      'POST /catalog/imports/:id/discard': { version: 1 },
      'GET /history/:resourceType/:id': undefined,
      'POST /sync/conflicts/:id/resolve': { resolution: 'Test fremder Mandant' },
      'PATCH /finance/registers/:id': { version: 1, name: 'Fremd' },
      'GET /finance/invoices/:id': undefined,
      'GET /vouchers/:id': undefined,
      'POST /vouchers/:id/extend': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000e1', validUntil: '2031-01-01', reason: 'fremder Mandant' },
      'POST /vouchers/:id/cancel': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000e2', reason: 'fremder Mandant' },
      'POST /vouchers/:id/refund': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000e3', amountCents: 1, reason: 'fremder Mandant' },
      'POST /vouchers/:id/block': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000e4', block: true, reason: 'fremder Mandant' },
      'PATCH /vouchers/:id/party': { recipientName: 'Fremd' },
      'GET /deposits/:id': undefined,
      'POST /deposits/:id/receive': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000d1', amountCents: 1, method: 'TRANSFER' },
      'POST /deposits/:id/refund': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000d2', amountCents: 1, method: 'TRANSFER', reason: 'fremder Mandant' },
      'POST /deposits/:id/cancel': { idempotencyKey: '0190a0a0-0000-7000-8000-0000000000d3', reason: 'fremder Mandant' },
      'PATCH /deposits/:id/party': { guestName: 'Fremd' },
      'GET /customers/:id': undefined,
      'PATCH /customers/:id': { version: 1, name: 'Fremd' },
      'GET /finance/invoices/:id/pdf': undefined,
    };
    const idFor = (r: RouteDef): string => {
      const p = r.path;
      if (p.startsWith('/users')) return foreignIds.user!;
      if (p.startsWith('/employees')) return foreignIds.employee!;
      if (p.startsWith('/roles')) return foreignIds.role!;
      if (p.startsWith('/devices')) return foreignIds.device!;
      if (p.startsWith('/auth')) return foreignIds.session!;
      if (p.startsWith('/tax/classes')) return foreignIds.taxClass!;
      if (p.startsWith('/tax/rates')) return foreignIds.taxRate!;
      if (p.startsWith('/catalog/categories')) return foreignIds.category!;
      if (p.startsWith('/catalog/courses')) return foreignIds.course!;
      if (p.startsWith('/catalog/labels')) return foreignIds.label!;
      if (p.startsWith('/catalog/modifier-groups')) return foreignIds.modifierGroup!;
      if (p.startsWith('/catalog/products') || p.startsWith('/history')) return foreignIds.product!;
      if (p.startsWith('/catalog/price-lists')) return foreignIds.priceList!;
      if (p.startsWith('/catalog/pos-layouts')) return foreignIds.posLayout!;
      if (p.startsWith('/floor/areas')) return foreignIds.area!;
      if (p.startsWith('/floor/tables')) return foreignIds.table!;
      if (p.startsWith('/floor/combinations')) return foreignIds.combination!;
      if (p.startsWith('/stations')) return foreignIds.station!;
      if (p.startsWith('/printers')) return foreignIds.printer!;
      if (p.startsWith('/files')) return foreignIds.file!;
      if (p.startsWith('/catalog/imports')) return foreignIds.importRun!;
      if (p.startsWith('/sync/conflicts')) return foreignIds.syncConflict!;
      if (p.startsWith('/finance/registers')) return foreignIds.register!;
      if (p.startsWith('/finance/invoices')) return foreignIds.invoice!;
      if (p.startsWith('/vouchers')) return foreignIds.voucher!;
      if (p.startsWith('/deposits')) return foreignIds.deposit!;
      if (p.startsWith('/customers')) return foreignIds.customer!;
      throw new Error(`keine fremde ID für ${routeKey(r)}`);
    };
    const idRoutes = protectedRoutes().filter((r) => r.path.includes(':id'));
    expect(idRoutes.map(routeKey).sort()).toEqual(Object.keys(bodies).sort());
    for (const r of idRoutes) {
      const c = authorized(r);
      const res = await call(c, r, concretePath(r, idFor(r)), bodies[routeKey(r)]);
      expect(res.status, `${routeKey(r)} ${JSON.stringify(res.body)}`).toBe(404);
    }
  });
});
