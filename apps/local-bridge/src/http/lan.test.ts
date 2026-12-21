import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { ANNA, CHEF, DEV_A, P_BEER, PINS, PR_BAR, T1, U, assertionFor, burgerLine, envelope, harness, type Harness } from '../test/fixtures.js';
import { createBridgeApp, type BridgeApp } from './app.js';
import { ConfigError, loadConfig } from '../config.js';

let current: BridgeApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});

async function setup() {
  const h = await harness();
  current = await createBridgeApp(h.bridge);
  const srv = current.app.getHttpServer();
  const http = request(srv);
  const deviceToken = (await http.post('/lan/v1/device/token').send({ deviceId: DEV_A, assertion: await assertionFor(h, DEV_A) }).expect(200)).body.token as string;
  const auth = { Authorization: `Bearer ${deviceToken}` };
  const login = async (employeeId = ANNA) => (await http.post('/lan/v1/session/pin').set(auth).send({ employeeId, pin: PINS[employeeId] }).expect(200)).body.sessionToken as string;
  return { h, http, srv, deviceToken, auth, login };
}

describe('[TST-048] [OFF-023] [SEC-003] LAN-Schnittstelle der Bridge', () => {
  it('[SEC-003] jeder Endpunkt außer health/device-token verlangt ein Gerätetoken; Bestellaktionen eine PIN-Sitzung', async () => {
    const { http, auth } = await setup();
    const health = (await http.get('/lan/v1/health').expect(200)).body;
    expect(health).toEqual({ status: 'ok', provisioned: true, ready: false, serverTime: expect.any(String) });
    for (const [m, p] of [['get', '/lan/v1/staff'], ['get', '/lan/v1/state'], ['post', '/lan/v1/session/pin'], ['post', '/lan/v1/commands'], ['get', '/lan/v1/printers'], ['post', `/lan/v1/printers/${PR_BAR}/test`], ['post', '/lan/v1/sold-out'], ['post', '/lan/v1/session/logout']] as const) {
      const r = await http[m](p).send({});
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body.error.code).toBe('UNAUTHENTICATED');
    }
    for (const [m, p] of [['post', '/lan/v1/commands'], ['get', '/lan/v1/printers'], ['post', `/lan/v1/printers/${PR_BAR}/test`], ['post', '/lan/v1/sold-out']] as const) {
      const r = await http[m](p).set(auth).send({});
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body.error.code).toBe('SESSION_REQUIRED');
    }
    const r = await http.get('/lan/v1/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('[AUTH-013] PIN-Bildschirm, Anmeldung, Befehl, Zustand, Abmeldung', async () => {
    const { http, auth, login } = await setup();
    expect((await http.get('/lan/v1/staff').set(auth).expect(200)).body.items).toHaveLength(4);
    await http.post('/lan/v1/session/pin').set(auth).send({ employeeId: ANNA, pin: '12' }).expect(400);
    const bad = await http.post('/lan/v1/session/pin').set(auth).send({ employeeId: ANNA, pin: '0000' }).expect(401);
    expect(bad.body.error.code).toBe('AUTH_PIN_INVALID');
    const session = await login();
    const s = { ...auth, 'X-Boho-Session': session };
    const cmd = envelope({ type: 'order.open', orderId: U(500), serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null });
    const r = await http.post('/lan/v1/commands').set(s).send({ command: cmd }).expect(200);
    expect(r.body).toMatchObject({ status: 'accepted', locationSeq: 1 });
    expect((await http.post('/lan/v1/commands').set(s).send({ command: cmd }).expect(200)).body).toMatchObject({ status: 'accepted', duplicate: true });
    expect((await http.post('/lan/v1/commands').set(s).send({ command: { ...cmd, schemaVersion: 2, eventId: U(9001) } }).expect(200)).body).toMatchObject({ status: 'rejected', error: { code: 'UNSUPPORTED_SCHEMA_VERSION' } });
    const state = (await http.get('/lan/v1/state').set(auth).expect(200)).body;
    expect(state).toMatchObject({ lastSeq: 1, masterDataVersion: 1, state: { tables: { [T1]: { status: 'OCCUPIED' } } } });
    await http.post('/lan/v1/session/logout').set(s).expect(204);
    expect((await http.post('/lan/v1/commands').set(s).send({ command: cmd }).expect(401)).body.error.code).toBe('SESSION_REQUIRED');
  });

  it('[PERM-005] Freigabe per PIN im selben Aufruf; Validierung der Anfrage', async () => {
    const { http, auth, login } = await setup();
    const s = { ...auth, 'X-Boho-Session': await login() };
    const send = (command: unknown, approval?: unknown) => http.post('/lan/v1/commands').set(s).send(approval ? { command, approval } : { command });
    await send(envelope({ type: 'order.open', orderId: U(500), serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null })).expect(200);
    await send(envelope({ type: 'order.addLine', orderId: U(500), line: burgerLine(U(600)) })).expect(200);
    const discount = envelope({ type: 'order.setDiscount', orderId: U(500), discount: { kind: 'PERCENT', bp: 10_000 }, reason: 'Offert' });
    expect((await send(discount).expect(200)).body).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_REQUIRED' } });
    const d2 = envelope({ type: 'order.setDiscount', orderId: U(500), discount: { kind: 'PERCENT', bp: 10_000 }, reason: 'Offert' });
    expect((await send(d2, { employeeId: CHEF, pin: PINS[CHEF] }).expect(200)).body).toMatchObject({ status: 'accepted' });
    await http.post('/lan/v1/commands').set(s).send({ command: d2, extra: 1 }).expect(400);
  });

  it('[CAT-012] [ARC-006] WebSocket verteilt Änderungen sofort; ohne gültiges Gerätetoken keine Verbindung', async () => {
    const { http, auth, login, srv, deviceToken } = await setup();
    await new Promise<void>((resolve) => (srv.listening ? resolve() : srv.listen(0, resolve)));
    const port = (srv.address() as AddressInfo).port;
    const refused = new WebSocket(`ws://127.0.0.1:${port}/lan/v1/ws`, ['boho-v1', 'falsch']);
    await new Promise<void>((resolve) => refused.on('error', () => resolve()));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/lan/v1/ws`, ['boho-v1', deviceToken]);
    const messages: { type: string }[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (d) => {
        messages.push(JSON.parse(String(d)) as { type: string });
        if (messages.length === 1) resolve();
      });
      ws.on('error', reject);
    });
    expect(messages[0]).toEqual({ type: 'hello', lastSeq: 0 });
    const s = { ...auth, 'X-Boho-Session': await login(CHEF) };
    const t0 = Date.now();
    await http.post('/lan/v1/sold-out').set(s).send({ productId: P_BEER, soldOut: true }).expect(204);
    await expect.poll(() => messages.some((m) => m.type === 'soldOut'), { timeout: 1000 }).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000); // CAT-012: < 1 s
    ws.close();
  });

  it('[PAY-002] [SEC-012] Kartennummern werden vor jeder Verarbeitung abgewiesen und nie gespeichert', async () => {
    const { h, http, auth, login } = await setup();
    const s = { ...auth, 'X-Boho-Session': await login() };
    const before = (h.db.prepare('SELECT COUNT(*) AS c FROM journal').get() as { c: number }).c;
    const pan = '4111111111111111';
    const cmd = envelope({ type: 'order.open', orderId: U(510), serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: pan, pickupAt: null });
    const r = await http.post('/lan/v1/commands').set(s).send({ command: cmd }).expect(400);
    expect(r.body).toEqual({ error: { code: 'CARD_DATA_REJECTED', details: { path: 'body.command.command.customerName' } } });
    expect(JSON.stringify(r.body)).not.toContain(pan);
    await http.post('/lan/v1/commands').set(s).send({ command: cmd, cvv: '123' }).expect(400);
    expect((h.db.prepare('SELECT COUNT(*) AS c FROM journal').get() as { c: number }).c).toBe(before);
  });

  it('[PRT-018] [PRT-012] Druckstatus und Testseite über die LAN-Schnittstelle', async () => {
    const { http, auth, login, h } = await setup();
    const chef = { ...auth, 'X-Boho-Session': await login(CHEF) };
    const r = await http.post(`/lan/v1/printers/${PR_BAR}/test`).set(chef).send({ locale: 'de' }).expect(202);
    expect(r.body.jobId).toMatch(/^test:/);
    await http.post('/lan/v1/printers/nicht-uuid/test').set(chef).send({}).expect(400);
    await h.bridge.spooler.tick();
    const status = (await http.get('/lan/v1/printers').set(chef).expect(200)).body.items;
    expect(status.find((p: { printerId: string }) => p.printerId === PR_BAR)).toMatchObject({ queued: 0, lastError: null });
    expect(status.find((p: { printerId: string }) => p.printerId === PR_BAR).lastPrintedAt).not.toBeNull();
  });

  it('[SEC-015] unbekannte Route 404, zu große Anfrage 413, keine internen Details', async () => {
    const { http, auth } = await setup();
    expect((await http.get('/lan/v1/gibt-es-nicht').set(auth).expect(404)).body).toEqual({ error: { code: 'NOT_FOUND' } });
    const big = await http.post('/lan/v1/commands').set(auth).set('Content-Type', 'application/json').send(JSON.stringify({ x: 'a'.repeat(300_000) }));
    expect(big.status).toBe(413);
  });
});

describe('[TST-048] [SEC-003] TLS im LAN', () => {
  it('[SEC-003] Bridge spricht HTTPS mit Standortzertifikat', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'boho-tls-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=bridge.test', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
    const h = await harness();
    current = await createBridgeApp(h.bridge, { https: { cert: readFileSync(join(dir, 'c.pem')), key: readFileSync(join(dir, 'k.pem')) } });
    const r = await request(current.app.getHttpServer()).get('/lan/v1/health').ca(readFileSync(join(dir, 'c.pem'))).disableTLSCerts();
    expect(r.status).toBe(200);
    expect(current.app.getHttpServer().constructor.name).toBe('Server');
    expect('setSecureContext' in current.app.getHttpServer()).toBe(true); // https.Server
  });
});

describe('[TST-048] [SEC-003] Konfiguration', () => {
  const base = { BRIDGE_TENANT_ID: U(1), BRIDGE_LOCATION_ID: U(2) };
  it('TLS ist außerhalb von Entwicklung/Test Pflicht; Stammdatendatei nicht in Produktion', () => {
    expect(loadConfig(base)).toMatchObject({ BRIDGE_ENV: 'development', BRIDGE_PORT: 8443, BRIDGE_RIGHTS_MAX_AGE_HOURS: 72, BRIDGE_SESSION_IDLE_SECONDS: 60 });
    expect(() => loadConfig({ ...base, BRIDGE_ENV: 'production' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, BRIDGE_ENV: 'production', BRIDGE_TLS_CERT_FILE: 'c', BRIDGE_TLS_KEY_FILE: 'k', BRIDGE_MASTER_DATA_FILE: 'm' })).toThrow(/Stammdaten/);
    const cloud = { BRIDGE_CLOUD_URL: 'https://api.example.com/api/v1', BRIDGE_DEVICE_ID: U(3), BRIDGE_DEVICE_KEY_FILE: '/etc/boho/bridge.key' };
    expect(loadConfig({ ...base, ...cloud, BRIDGE_ENV: 'production', BRIDGE_TLS_CERT_FILE: 'c', BRIDGE_TLS_KEY_FILE: 'k', BRIDGE_BACKUP_DIR: '/var/lib/boho/backup' }).BRIDGE_ENV).toBe('production');
    expect(() => loadConfig({ BRIDGE_TENANT_ID: 'x' })).toThrow(ConfigError);
  });

  it('[TST-049] Cloud-Abgleich: Angaben nur gemeinsam, außerhalb von Entwicklung/Test Pflicht und nur über HTTPS', () => {
    const prod = { ...base, BRIDGE_ENV: 'production', BRIDGE_TLS_CERT_FILE: 'c', BRIDGE_TLS_KEY_FILE: 'k' };
    expect(() => loadConfig(prod)).toThrow(/Cloud-Abgleich Pflicht/);
    expect(() => loadConfig({ ...base, BRIDGE_CLOUD_URL: 'https://api.example.com/api/v1' })).toThrow(/nur gemeinsam/);
    expect(() => loadConfig({ ...prod, BRIDGE_CLOUD_URL: 'http://api.example.com/api/v1', BRIDGE_DEVICE_ID: U(3), BRIDGE_DEVICE_KEY_FILE: 'k' })).toThrow(/HTTPS/);
    expect(loadConfig({ ...base, BRIDGE_CLOUD_URL: 'http://localhost:3000/api/v1', BRIDGE_DEVICE_ID: U(3), BRIDGE_DEVICE_KEY_FILE: 'k' }).BRIDGE_SYNC_INTERVAL_SECONDS).toBe(5);
  });
});
void (null as unknown as Harness);
