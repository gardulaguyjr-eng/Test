import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDevice } from '@boho/test-utils';
import { Client, createHarness, PIN, type Harness } from './test/harness.js';

let h: Harness;
let owner: Client;
beforeAll(async () => {
  h = await createHarness('boho_test_api_devices');
  owner = await h.login('owner@demo-bistro.example.com');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

const A = () => h.seed.tenants['demo-bistro']!;

async function pairDevice(name = 'Kasse 1') {
  const code = await owner.post('/devices/pairing-codes', { locationId: A().locationId, type: 'POS', name });
  expect(code.status).toBe(201);
  const dev = createTestDevice();
  const pair = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.1.0' });
  expect(pair.status).toBe(201);
  const deviceId = pair.body.deviceId as string;
  const tokenRes = await h.client().post('/devices/token', { deviceId, assertion: await dev.assertion(deviceId) });
  expect(tokenRes.status).toBe(200);
  const client = h.client();
  client.bearer = tokenRes.body.accessToken;
  return { dev, deviceId, client, code: code.body.code as string };
}

async function employeeId(name: string, tenant = 'demo-bistro') {
  const e = await h.db.system.employee.findFirstOrThrow({ where: { displayName: name, tenant: { slug: tenant } } });
  return e.id;
}

describe('[AUTH-011] Gerätekopplung', () => {
  it('[AUTH-011] Code ist kurzlebig, einmalig und nur als Hash gespeichert; Gerät ist an den Standort gebunden', async () => {
    const { deviceId, code } = await pairDevice();
    const d = await h.db.system.device.findUniqueOrThrow({ where: { id: deviceId } });
    expect(d.locationId).toBe(A().locationId);
    expect(d.tenantId).toBe(A().tenantId);
    const pc = await h.db.system.devicePairingCode.findFirstOrThrow({ where: { tenantId: A().tenantId } });
    expect(pc.codeHash).not.toContain(code.replace('-', ''));
    expect(pc.expiresAt.getTime() - pc.createdAt.getTime()).toBeLessThanOrEqual(10 * 60_000 + 1000);
    const again = await h.client().post('/devices/pair', { code, publicKeyPem: createTestDevice().publicKeyPem });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('DEVICE_PAIRING_CODE_INVALID');
  });

  it('[AUTH-011] ungültiger öffentlicher Schlüssel und abgelaufener Code werden abgelehnt', async () => {
    const code = await owner.post('/devices/pairing-codes', { locationId: A().locationId, type: 'KDS', name: 'KDS' });
    const bad = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----' });
    expect(bad.body.error.code).toBe('DEVICE_PUBLIC_KEY_INVALID');
    await h.db.system.devicePairingCode.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: createTestDevice().publicKeyPem });
    expect(expired.body.error.code).toBe('DEVICE_PAIRING_CODE_INVALID');
  });

  it('[AUTH-011] Standort eines fremden Mandanten ist nicht wählbar', async () => {
    const r = await owner.post('/devices/pairing-codes', { locationId: h.seed.tenants['demo-isolation']!.locationId, type: 'POS', name: 'x' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('LOCATION_NOT_FOUND');
  });

  it('[AUTH-011] Gerätebehauptung: falscher Schlüssel und Wiederholung werden abgelehnt', async () => {
    const { dev, deviceId } = await pairDevice('Kasse 2');
    const other = createTestDevice();
    expect((await h.client().post('/devices/token', { deviceId, assertion: await other.assertion(deviceId) })).status).toBe(401);
    const assertion = await dev.assertion(deviceId);
    expect((await h.client().post('/devices/token', { deviceId, assertion })).status).toBe(200);
    expect((await h.client().post('/devices/token', { deviceId, assertion })).status).toBe(401);
  });

  it('[PERM-006] Gerätetoken hat keine fachlichen Rechte und funktioniert nicht als Cookie', async () => {
    const { client } = await pairDevice('Kasse 3');
    expect((await client.get('/users')).status).toBe(403);
    const cookieOnly = h.client();
    const r = await cookieOnly.agent.get('/api/v1/auth/me').set('cookie', `boho_at=${client.bearer}`);
    expect(r.status).toBe(401);
  });
});

describe('[AUTH-013] Mitarbeiter-PIN', () => {
  it('[AUTH-013] PIN-Anmeldung nur über ein gekoppeltes Gerät', async () => {
    const id = await employeeId('Alex Service');
    expect((await h.client().post('/auth/pin/login', { employeeId: id, pin: PIN })).status).toBe(401);
    const { client } = await pairDevice('Kasse PIN');
    const r = await client.post('/auth/pin/login', { employeeId: id, pin: PIN });
    expect(r.status).toBe(200);
    expect(r.body.session.permissions).toContain('order.create');
    expect(r.body.session.permissions).not.toContain('user.manage');
    const emp = h.client();
    emp.bearer = r.body.accessToken;
    const me = await emp.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.principal.type).toBe('employee');
    expect((await emp.get('/users')).status).toBe(403);
  });

  it('[AUTH-013] PIN ist mit Argon2id gespeichert; eigene Fehlversuchssperre', async () => {
    const id = await employeeId('Sam Bar');
    const e = await h.db.system.employee.findUniqueOrThrow({ where: { id } });
    expect(e.pinHash).toMatch(/^\$argon2id\$/);
    const { client } = await pairDevice('Kasse Sperre');
    for (let i = 0; i < 5; i++) expect((await client.post('/auth/pin/login', { employeeId: id, pin: '111999' })).status).toBe(401);
    const locked = await client.post('/auth/pin/login', { employeeId: id, pin: PIN });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('AUTH_PIN_LOCKED');
    // Manager setzt die PIN neu und hebt damit die Sperre auf
    const reset = await owner.send('put', `/employees/${id}/pin`, { pin: '402817' });
    expect(reset.status).toBe(200);
    expect((await client.post('/auth/pin/login', { employeeId: id, pin: '402817' })).status).toBe(200);
  });

  it('[AUTH-013] Mitarbeiter ändert die eigene PIN; triviale PIN wird abgelehnt', async () => {
    const id = await employeeId('Robin Cuisine');
    const { client } = await pairDevice('Kasse Wechsel');
    const login = await client.post('/auth/pin/login', { employeeId: id, pin: PIN });
    const emp = h.client();
    emp.bearer = login.body.accessToken;
    expect((await emp.post('/auth/pin/change', { currentPin: PIN, newPin: '123456' })).body.error.code).toBe('AUTH_PIN_POLICY');
    expect((await emp.post('/auth/pin/change', { currentPin: '000001', newPin: '640372' })).status).toBe(401);
    expect((await emp.post('/auth/pin/change', { currentPin: PIN, newPin: '640372' })).status).toBe(204);
    expect((await client.post('/auth/pin/login', { employeeId: id, pin: '640372' })).status).toBe(200);
  });

  it('[SEC-024] Mitarbeiter eines anderen Mandanten kann sich am Gerät nicht anmelden', async () => {
    const kim = await employeeId('Kim Service', 'demo-isolation');
    const { client } = await pairDevice('Kasse Fremd');
    const r = await client.post('/auth/pin/login', { employeeId: kim, pin: PIN });
    expect(r.status).toBe(401);
  });
});

describe('[AUTH-012] Gerätewiderruf', () => {
  it('[AUTH-012] widerrufenes Gerät erhält sofort 401; Mitarbeitersitzungen des Geräts enden', async () => {
    const { client, deviceId, dev } = await pairDevice('Kasse Widerruf');
    const login = await client.post('/auth/pin/login', { employeeId: await employeeId('Charlie Extra'), pin: PIN });
    expect(login.status).toBe(200);
    const emp = h.client();
    emp.bearer = login.body.accessToken;
    const list = await owner.get('/devices');
    expect(list.body.items.some((d: { id: string }) => d.id === deviceId)).toBe(true);
    const rev = await owner.post(`/devices/${deviceId}/revoke`);
    expect(rev.status).toBe(200);
    expect(rev.body.status).toBe('REVOKED');
    const r = await client.get('/auth/me');
    expect([401, 403]).toContain(r.status);
    expect((await client.post('/auth/pin/login', { employeeId: await employeeId('Charlie Extra'), pin: PIN })).body.error.code).toBe('DEVICE_REVOKED');
    expect((await emp.get('/auth/me')).status).toBe(401);
    const tok = await h.client().post('/devices/token', { deviceId, assertion: await dev.assertion(deviceId) });
    expect(tok.body.error.code).toBe('DEVICE_REVOKED');
    const audit = await owner.get('/audit-logs?resourceType=device');
    const actions = audit.body.items.map((i: { action: string }) => i.action);
    expect(actions).toEqual(expect.arrayContaining(['device.paired', 'device.revoked']));
  });
});
