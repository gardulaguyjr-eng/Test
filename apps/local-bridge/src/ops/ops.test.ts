import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { ANNA, DEV_A, LOC, PINS, T1, U, assertionFor, envelope, harness, type Harness } from '../test/fixtures.js';
import { BridgeCore } from '../core/bridge.js';
import { openDatabase } from '../store/database.js';
import { createBridgeApp, type BridgeApp } from '../http/app.js';
import { loadConfig } from '../config.js';
import { bridgeMetrics, tokenMatches, WsStats } from './metrics.js';
import { selfCheck } from './self-check.js';
import { SnapshotService, verifySnapshot } from './snapshots.js';

const dirs: string[] = [];
let current: BridgeApp | null = null;
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'boho-ops-'));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  await current?.close();
  current = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const TOKEN = 'm'.repeat(40);

let orderN = 700;
async function openOrder(h: Harness) {
  const { token } = await h.bridge.deviceToken(DEV_A, await assertionFor(h, DEV_A));
  const dev = h.bridge.authenticateDevice(token);
  const { sessionToken } = await h.bridge.pinLogin(dev, ANNA, PINS[ANNA]!);
  const s = h.bridge.authenticateSession(dev, sessionToken);
  const r = await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId: U(orderN++), serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null }));
  expect(r.status).toBe('accepted');
}

describe('[TST-052] [BAK-008] Stündliche Sicherung der Bridge-Datenbank', () => {
  it('erstellt eine geprüfte Kopie mit Prüfsumme; die Kopie enthält das Journal', async () => {
    const h = await harness();
    await openOrder(h);
    const dir = tmp();
    const logs: Record<string, unknown>[] = [];
    const s = new SnapshotService({ db: h.db, dir, clock: h.clock, log: (e) => logs.push(e) });
    const r = await s.run();
    expect(r.file).toMatch(/bridge-20261221T110000Z\.db$/);
    expect(readdirSync(dir).sort()).toEqual(['bridge-20261221T110000Z.db', 'bridge-20261221T110000Z.db.sha256']);
    // dateibasierte Quelle im WAL-Modus: die Kopie bleibt eine einzelne Datei
    const fileDb = openDatabase(join(tmp(), 'src.db'));
    const d2 = tmp();
    await new SnapshotService({ db: fileDb, dir: d2, clock: h.clock }).run();
    expect(readdirSync(d2).sort()).toEqual(['bridge-20261221T110000Z.db', 'bridge-20261221T110000Z.db.sha256']);
    fileDb.close();
    expect(readFileSync(`${r.file}.sha256`, 'utf8')).toBe(`${r.sha256}  bridge-20261221T110000Z.db\n`);
    const v = verifySnapshot(r.file);
    expect(v).toMatchObject({ ok: true, journalSeq: h.bridge.lastSeq });
    expect(h.bridge.lastSeq).toBeGreaterThan(0);
    expect(s.status).toMatchObject({ lastSuccessAt: '2026-12-21T11:00:00.000Z', lastError: null, failures: 0 });
    expect(logs.at(-1)).toMatchObject({ msg: 'bridge snapshot' });
  });

  it('erkennt beschädigte Kopien (Prüfsumme) und fehlende Prüfsummendatei', async () => {
    const h = await harness();
    const dir = tmp();
    const r = await new SnapshotService({ db: h.db, dir, clock: h.clock }).run();
    const bytes = readFileSync(r.file);
    bytes[bytes.length - 10] = bytes[bytes.length - 10]! ^ 0xff;
    writeFileSync(r.file, bytes);
    expect(verifySnapshot(r.file)).toMatchObject({ ok: false });
    rmSync(`${r.file}.sha256`);
    expect(verifySnapshot(r.file)).toMatchObject({ ok: false });
  });

  it('behält nur die letzten N Sicherungen; gleichzeitige Aufrufe laufen nur einmal', async () => {
    const h = await harness();
    const dir = tmp();
    const s = new SnapshotService({ db: h.db, dir, clock: h.clock, keep: 3 });
    const [a, b] = await Promise.all([s.run(), s.run()]);
    expect(a.file).toBe(b.file);
    for (let i = 0; i < 4; i++) {
      h.clock.advance(3_600_000);
      await s.run();
    }
    const files = s.list();
    expect(files).toHaveLength(3);
    expect(files[0]).toBe('bridge-20261221T130000Z.db');
    expect(readdirSync(dir)).toHaveLength(6);
    // ein neuer Dienst übernimmt den Stand der vorhandenen Dateien
    expect(new SnapshotService({ db: h.db, dir, clock: h.clock }).status.lastFile).toBe('bridge-20261221T150000Z.db');
  });

  it('zählt Fehler und hinterlässt keine halben Dateien', async () => {
    const h = await harness();
    const dir = tmp();
    const blocker = join(dir, 'file');
    writeFileSync(blocker, 'x');
    const s = new SnapshotService({ db: h.db, dir: blocker, clock: h.clock });
    await expect(s.run()).rejects.toThrow();
    expect(s.status.failures).toBe(1);
    expect(s.status.lastError).toBeTruthy();
    expect(readdirSync(dir)).toEqual(['file']);
  });
});

describe('[TST-052] [OPS-007] Selbstprüfung', () => {
  it('meldet jede Teilprüfung; Druckdienst und Sicherungsalter werden berücksichtigt', async () => {
    const h = await harness();
    const dir = tmp();
    const s = new SnapshotService({ db: h.db, dir, clock: h.clock });
    let c = selfCheck(h.bridge, h.db, s, h.clock.now());
    expect(c.ok).toBe(false);
    expect(c.checks.filter((x) => !x.ok).map((x) => x.name).sort()).toEqual(['printSpooler', 'snapshots']);
    h.bridge.spooler.start();
    await s.run();
    c = selfCheck(h.bridge, h.db, s, h.clock.now());
    expect(c).toEqual({ ok: true, checks: ['database', 'masterData', 'journal', 'printSpooler', 'snapshots'].map((name) => ({ name, ok: true })) });
    h.clock.advance(2 * 3_600_000 + 1000);
    expect(selfCheck(h.bridge, h.db, s, h.clock.now()).checks.find((x) => x.name === 'snapshots')!.ok).toBe(false);
    await h.bridge.spooler.stop();
  });

  it('ohne Stammdaten nicht bereit', async () => {
    const h = await harness();
    const empty = new BridgeCore({ db: openDatabase(':memory:'), clock: h.clock, tenantId: h.md.tenantId, locationId: LOC, transport: h.printers.transport });
    empty.spooler.start();
    const c = selfCheck(empty, empty.db, null, h.clock.now());
    expect(c.ok).toBe(false);
    expect(c.checks.find((x) => x.name === 'masterData')!.ok).toBe(false);
    expect(c.checks.some((x) => x.name === 'snapshots')).toBe(false);
    await empty.spooler.stop();
  });
});

describe('[TST-052] [MON-004] [MON-005] [MON-006] [MON-007] Metriken', () => {
  it('liefert Prometheus-Text ohne Personendaten', async () => {
    const h = await harness();
    await openOrder(h);
    const ws = new WsStats();
    ws.connected = 2;
    ws.connectionsTotal = 5;
    const text = bridgeMetrics({ bridge: h.bridge, ws, snapshots: null, check: selfCheck(h.bridge, h.db, null, h.clock.now()), now: h.clock.now(), auditBacklog: 3 });
    expect(text).toContain('# TYPE boho_bridge_ws_connected gauge');
    expect(text).toContain('boho_bridge_ws_connected 2');
    expect(text).toContain('boho_bridge_ws_connections_total 5');
    expect(text).toContain(`boho_bridge_journal_seq ${h.bridge.lastSeq}`);
    expect(text).toContain('boho_bridge_audit_backlog 3');
    expect(text).toMatch(/boho_bridge_printer_up\{printer="[0-9a-f-]{36}"\} -?1/);
    expect(text).not.toMatch(/Anna|Burger|Démo|pin/i);
    for (const line of text.trim().split('\n')) expect(line).toMatch(/^(# (HELP|TYPE) boho_bridge_\w+ .+|boho_bridge_\w+(\{[^}]*\})? -?\d+(\.\d+)?)$/);
  });

  it('Tokenvergleich ist konstant und lehnt Abweichungen ab', () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches(TOKEN, `${TOKEN}x`)).toBe(false);
    expect(tokenMatches(TOKEN, undefined)).toBe(false);
    expect(tokenMatches(TOKEN, 'n'.repeat(40))).toBe(false);
  });

  it('[SEC-003] Endpunkt: ohne Token abgeschaltet (404), mit falschem Token 401, sonst Text; health meldet ready', async () => {
    const h = await harness();
    current = await createBridgeApp(h.bridge);
    let http = request(current.app.getHttpServer());
    expect((await http.get('/lan/v1/metrics').expect(404)).body.error.code).toBe('NOT_FOUND');
    expect((await http.get('/lan/v1/health').expect(200)).body.ready).toBe(false);
    await current.close();

    const dir = tmp();
    const snapshots = new SnapshotService({ db: h.db, dir, clock: h.clock });
    await snapshots.run();
    h.bridge.spooler.start();
    current = await createBridgeApp(h.bridge, { snapshots, metricsToken: TOKEN });
    http = request(current.app.getHttpServer());
    expect((await http.get('/lan/v1/metrics').expect(401)).body.error.code).toBe('UNAUTHENTICATED');
    await http.get('/lan/v1/metrics').set('Authorization', `Bearer ${'x'.repeat(40)}`).expect(401);
    // ein Gerätetoken genügt nicht
    const deviceToken = (await http.post('/lan/v1/device/token').send({ deviceId: DEV_A, assertion: await assertionFor(h, DEV_A) }).expect(200)).body.token as string;
    await http.get('/lan/v1/metrics').set('Authorization', `Bearer ${deviceToken}`).expect(401);
    const r = await http.get('/lan/v1/metrics').set('Authorization', `Bearer ${TOKEN}`).expect(200);
    expect(r.headers['content-type']).toMatch(/^text\/plain/);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.text).toContain('boho_bridge_ready 1');
    expect(r.text).toMatch(/boho_bridge_snapshot_age_seconds 0/);
    expect((await http.get('/lan/v1/health').expect(200)).body).toMatchObject({ status: 'ok', provisioned: true, ready: true });
    await h.bridge.spooler.stop();
  });
});

describe('[TST-052] [BAK-008] Konfiguration', () => {
  const base = { BRIDGE_TENANT_ID: U(1), BRIDGE_LOCATION_ID: U(2) };
  it('Sicherung außerhalb von Entwicklung/Test Pflicht; Metrik-Token mindestens 32 Zeichen', () => {
    const prod = { ...base, BRIDGE_ENV: 'staging', BRIDGE_TLS_CERT_FILE: '/c', BRIDGE_TLS_KEY_FILE: '/k', BRIDGE_CLOUD_URL: 'https://api.example.com/api/v1', BRIDGE_DEVICE_ID: U(3), BRIDGE_DEVICE_KEY_FILE: '/d' };
    expect(() => loadConfig(prod)).toThrow(/BRIDGE_BACKUP_DIR/);
    expect(loadConfig({ ...prod, BRIDGE_BACKUP_DIR: '/b' })).toMatchObject({ BRIDGE_SNAPSHOT_KEEP: 48, BRIDGE_SNAPSHOT_INTERVAL_MINUTES: 60 });
    expect(() => loadConfig({ ...base, BRIDGE_METRICS_TOKEN: 'short' })).toThrow(/BRIDGE_METRICS_TOKEN/);
  });
});

describe('[TST-052] [ARC-008] Lokale Datenbank', () => {
  it('Datei-Datenbank läuft im WAL-Modus mit Fremdschlüsseln', async () => {
    const dir = tmp();
    const db = openDatabase(join(dir, 'bridge.db'));
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    db.close();
  });
});
