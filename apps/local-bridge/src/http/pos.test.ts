import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeError } from '../core/errors.js';
import { CloudError } from '../sync/cloud-client.js';
import { createPairingHandler } from '../sync/pairing.js';
import { DEV_A, LOC, U, assertionFor, harness } from '../test/fixtures.js';
import { POS_CSP, createBridgeApp, type BridgeApp } from './app.js';
import type { PairingHandler } from './lan.controller.js';

let current: BridgeApp | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});

function posDir() {
  const dir = mkdtempSync(join(tmpdir(), 'boho-pos-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>pos</title><script type="module" src="/assets/app-abc123.js"></script>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(join(dir, 'sw.js'), 'self.addEventListener("fetch", () => {})');
  writeFileSync(join(dir, '.secret'), 'nope');
  return dir;
}

async function setup(pairing: PairingHandler | null = null) {
  const h = await harness();
  current = await createBridgeApp(h.bridge, { posDir: posDir(), pairing });
  const http = request(current.app.getHttpServer());
  const token = (await http.post('/lan/v1/device/token').send({ deviceId: DEV_A, assertion: await assertionFor(h, DEV_A) }).expect(200)).body.token as string;
  return { h, http, auth: { Authorization: `Bearer ${token}` } };
}

const pairBody = { code: 'ABCD-1234', publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA\n-----END PUBLIC KEY-----' };

describe('[TST-051] [ARC-010] Kassen-App über die Bridge', () => {
  it('[ARC-010] [SEC-012] liefert die App mit strenger CSP aus; Assets dauerhaft im Cache, index.html nie', async () => {
    const { http } = await setup();
    const index = await http.get('/').expect(200);
    expect(index.headers['content-security-policy']).toBe(POS_CSP);
    expect(POS_CSP).not.toContain("'unsafe-inline'");
    expect(POS_CSP).not.toContain("'unsafe-eval'");
    expect(index.headers['cache-control']).toBe('no-store');
    expect(index.text).toContain('app-abc123.js');
    const asset = await http.get('/assets/app-abc123.js').expect(200);
    expect(asset.headers['cache-control']).toContain('immutable');
    expect(asset.headers['content-security-policy']).toBe(POS_CSP);
    expect((await http.get('/sw.js').expect(200)).headers['cache-control']).toBe('no-store');
    // Einzelseitenanwendung: unbekannte Pfade liefern index.html, die LAN-Schnittstelle bleibt unberührt
    expect((await http.get('/tische/innen').expect(200)).text).toContain('app-abc123.js');
    const lan = await http.get('/lan/v1/unbekannt').expect(404);
    expect(lan.body.error.code).toBe('NOT_FOUND');
    // versteckte Dateien werden nie ausgeliefert
    expect((await http.get('/.secret')).text).not.toContain('nope');
  });

  it('[ARC-010] [SEC-003] Katalog nur mit Gerätetoken und ohne PIN-Hashes, Schlüssel und Druckeradressen', async () => {
    const { h, http, auth } = await setup();
    await http.get('/lan/v1/catalog').expect(401);
    const r = await http.get('/lan/v1/catalog').set(auth).expect(200);
    const text = JSON.stringify(r.body);
    for (const secret of ['pinHash', 'publicKeyPem', 'PUBLIC KEY', '192.0.2', 'argon2']) expect(text).not.toContain(secret);
    const md = h.bridge.masterData!;
    expect(r.body.version).toBe(md.version);
    expect(r.body.products).toHaveLength(md.products.length);
    expect(r.body.priceLists).toHaveLength(md.priceLists.length);
    expect(r.body.stations[0]).toEqual({ id: md.stations[0]!.id, name: md.stations[0]!.name });
    expect(r.body).not.toHaveProperty('staff');
    expect(r.body).not.toHaveProperty('devices');
    expect(r.body).not.toHaveProperty('printers');
  });

  it('[AUTH-010] Kopplung über die Bridge: ohne Cloud 503, Eingaben geprüft, höchstens 10 Versuche pro Minute', async () => {
    const offline = await setup(null);
    expect((await offline.http.post('/lan/v1/device/pair').send(pairBody).expect(503)).body.error.code).toBe('CLOUD_UNAVAILABLE');
    await current!.close();
    current = null;
    const calls: unknown[] = [];
    const { http } = await setup(async (b) => {
      calls.push(b);
      return { deviceId: U(300), locationId: LOC };
    });
    await http.post('/lan/v1/device/pair').send({ ...pairBody, extra: 1 }).expect(400);
    expect((await http.post('/lan/v1/device/pair').send(pairBody).expect(200)).body).toEqual({ deviceId: U(300), locationId: LOC });
    expect(calls).toEqual([pairBody]);
    for (let i = 0; i < 9; i++) await http.post('/lan/v1/device/pair').send(pairBody).expect(200);
    expect((await http.post('/lan/v1/device/pair').send(pairBody).expect(429)).body.error.code).toBe('RATE_LIMITED');
  });

  it('[AUTH-010] Kopplungs-Handler: falscher Standort 409, Cloud-Fehler werden durchgereicht, Stammdaten neu geladen', async () => {
    let refreshed = 0;
    const handler = (result: () => Promise<{ deviceId: string; locationId: string }>) => createPairingHandler({ pairDevice: result, refresh: async () => refreshed++, locationId: LOC });
    await expect(handler(async () => ({ deviceId: U(300), locationId: U(999) }))(pairBody)).rejects.toMatchObject({ status: 409, code: 'PAIRING_WRONG_LOCATION' });
    expect(refreshed).toBe(0);
    await expect(handler(async () => Promise.reject(new CloudError(400, 'PAIRING_CODE_INVALID')))(pairBody)).rejects.toMatchObject({ status: 400, code: 'PAIRING_CODE_INVALID' });
    await expect(handler(async () => Promise.reject(new CloudError(502, 'HTTP_ERROR')))(pairBody)).rejects.toMatchObject({ status: 503, code: 'CLOUD_UNAVAILABLE' });
    await expect(handler(async () => Promise.reject(new TypeError('fetch failed')))(pairBody)).rejects.toBeInstanceOf(BridgeError);
    await expect(handler(async () => ({ deviceId: U(300), locationId: LOC }))(pairBody)).resolves.toEqual({ deviceId: U(300), locationId: LOC });
    expect(refreshed).toBe(1);
  });

  it('[ARC-010] Bridge startet nicht mit einem Verzeichnis ohne index.html', async () => {
    const h = await harness();
    await expect(createBridgeApp(h.bridge, { posDir: mkdtempSync(join(tmpdir(), 'boho-empty-')) })).rejects.toThrow(/index.html/);
  });
});
