import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDevice } from '@boho/test-utils';
import { masterDataSnapshotSchema } from '@boho/validation';
import { SyncService } from './modules/sync/sync.service.js';
import { Client, createHarness, type Harness } from './test/harness.js';

let h: Harness;
let owner: Client;
let bridge: Client;
let bridgeId: string;

const A = () => h.seed.tenants['demo-bistro']!;
const ISO = () => h.seed.tenants['demo-isolation']!;

async function pair(type: 'POS' | 'BRIDGE', name: string, tenant: 'demo-bistro' | 'demo-isolation' = 'demo-bistro', who: Client = owner) {
  const loc = tenant === 'demo-bistro' ? A().locationId : ISO().locationId;
  const code = await who.post('/devices/pairing-codes', { locationId: loc, type, name });
  expect(code.status).toBe(201);
  const dev = createTestDevice();
  const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.2.0' });
  const deviceId = p.body.deviceId as string;
  const t = await h.client().post('/devices/token', { deviceId, assertion: await dev.assertion(deviceId) });
  expect(t.status).toBe(200);
  const client = h.client();
  client.bearer = t.body.accessToken;
  return { client, deviceId };
}

let seqCounter = 0;
async function employee(name: string) {
  return (await h.db.owner.employee.findFirstOrThrow({ where: { displayName: name, tenantId: A().tenantId } })).id;
}
function env(command: Record<string, unknown>, actorId: string, deviceId = randomUUID()) {
  seqCounter++;
  return { eventId: randomUUID(), schemaVersion: 1, issuedAt: new Date(Date.UTC(2026, 11, 21, 11, 0, seqCounter)).toISOString(), deviceId, actorId, approvedBy: null, command };
}
const entry = (locationSeq: number, envelope: Record<string, unknown>) => ({ locationSeq, envelope, deviceIssuedAt: envelope.issuedAt as string, acceptedAt: envelope.issuedAt as string });
function line(lineId: string) {
  const c = A().catalog!;
  return {
    lineId,
    product: { productId: c.productIds.FRIES!, variantId: null, sku: 'DEMO-FRIES', name: 'Frites', kitchenName: 'FRITES', taxClassId: c.taxClassIds.FOOD!, stationId: null, allergenKeys: [], unitPriceCents: 450, priceListId: null, openItem: false, manualPrice: false },
    quantity: 2, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null,
  };
}

beforeAll(async () => {
  h = await createHarness('boho_test_api_sync');
  owner = await h.login('owner@demo-bistro.example.com');
  ({ client: bridge, deviceId: bridgeId } = await pair('BRIDGE', 'Bridge Salle'));
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[OFF-007] Stammdaten für die Bridge', () => {
  it('[OFF-007][PERM-007] Schnappschuss nach Schema: Tische, Artikel, Preise, Drucker, Mitarbeiter mit PIN-Hash und Rechten', async () => {
    const r = await bridge.get('/sync/master-data');
    expect(r.status).toBe(200);
    const md = masterDataSnapshotSchema.parse(r.body.snapshot);
    expect(md.version).toBe(r.body.version);
    expect(md.tenantId).toBe(A().tenantId);
    expect(md.locationId).toBe(A().locationId);
    expect(md.tables.map((t) => t.id).sort()).toEqual(Object.values(A().floor!.tableIds).sort());
    expect(md.products.find((p) => p.id === A().catalog!.productIds.BURGER)).toMatchObject({ kind: 'SIMPLE', kitchenName: 'BURGER' });
    expect(md.priceLists.length).toBeGreaterThan(0);
    expect(md.printers.every((p) => p.statusQuery === true)).toBe(true);
    const alex = md.staff.find((s) => s.displayName === 'Alex Service')!;
    expect(alex.pinHash).toMatch(/^\$argon2id\$/);
    expect(alex.grants.map((g) => g.key)).toContain('order.create');
    expect(md.devices.find((d) => d.id === bridgeId)).toMatchObject({ type: 'BRIDGE', active: true });
    // Anzeigedaten der Kasse (Modul 2.10): übersetzte Namen, Kategorien, Bereiche, Tischpositionen
    const burgerId = A().catalog!.productIds.BURGER!;
    const shown = md.display!.products.find((p) => p.id === burgerId)!;
    expect(Object.keys(shown.name).sort()).toEqual(['de', 'en', 'fr']);
    expect(md.display!.categories.map((c) => c.id)).toContain(shown.categoryId);
    expect(md.display!.tables.map((t) => t.id).sort()).toEqual(md.tables.map((t) => t.id).sort());
    expect(md.display!.areas.length).toBeGreaterThan(0);
    const optionIds = md.modifierGroups.flatMap((g) => g.options.map((o) => o.id));
    expect(md.display!.modifierOptions.map((o) => o.id).sort()).toEqual(optionIds.sort());
    // kein Datensatz eines anderen Mandanten (TEN-002)
    const foreign = await h.db.owner.diningTable.findMany({ where: { tenantId: ISO().tenantId }, select: { id: true } });
    expect(JSON.stringify(md)).not.toContain(foreign[0]?.id ?? 'none');
  });

  it('[OFF-007] gleiche Version ohne Inhalt; Änderung im Katalog erhöht die Version', async () => {
    const first = await bridge.get('/sync/master-data');
    const same = await bridge.get(`/sync/master-data?knownVersion=${first.body.version}`);
    expect(same.body).toEqual({ version: first.body.version, snapshot: null });
    const stations = await owner.get('/stations');
    const st = stations.body.items[0];
    expect((await owner.send('patch', `/stations/${st.id}`, { version: st.version, locale: 'de' })).status).toBe(200);
    const next = await bridge.get(`/sync/master-data?knownVersion=${first.body.version}`);
    expect(next.body.version).toBe(first.body.version + 1);
    expect(next.body.snapshot.stations.find((s: { id: string }) => s.id === st.id).locale).toBe('de');
  });

  it('[SEC-003] nur eine BRIDGE: Kassengerät und Benutzer werden abgewiesen', async () => {
    const { client: pos } = await pair('POS', 'Kasse Sync');
    const r = await pos.get('/sync/master-data');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('SYNC_DEVICE_NOT_BRIDGE');
    expect((await owner.get('/sync/master-data')).status).toBe(403);
    expect((await bridge.get('/sync/bridges')).status).toBe(403);
  });
});

describe('[OFF-006] Journal Bridge → Cloud', () => {
  const orderId = randomUUID();
  let alex: string;
  let e1: Record<string, unknown>;
  let e2: Record<string, unknown>;

  beforeAll(async () => {
    alex = await employee('Alex Service');
    e1 = env({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [A().floor!.tableIds['3']!], guestCount: 2, customerName: null, pickupAt: null }, alex);
    e2 = env({ type: 'order.addLine', orderId, line: line(randomUUID()) }, alex);
  });

  it('[OFF-006][OFF-005] übernimmt lückenlos, speichert unveränderlich und baut die Bestellsicht', async () => {
    const r = await bridge.post('/sync/push', { journal: { fromSeq: 1, entries: [entry(1, e1), entry(2, e2)] }, audit: null, soldOut: [] });
    expect(r.status).toBe(200);
    expect(r.body.journal).toEqual({ status: 'ok', ackUpToSeq: 2, applied: 2, skipped: 0 });
    expect(r.body.cursors.journal).toBe(2);
    const events = await h.db.owner.domainEvent.findMany({ where: { locationId: A().locationId }, orderBy: { locationSeq: 'asc' } });
    expect(events.map((e) => e.commandType)).toEqual(['order.open', 'order.addLine']);
    expect(events[1]!.orderId).toBe(orderId);
    const o = await h.db.owner.orderProjection.findUniqueOrThrow({ where: { id: orderId } });
    expect(o).toMatchObject({ status: 'OPEN', lineCount: 1, totalCents: 900, lastSeq: 2, ownerId: alex });
    // append-only (OFF-005, DB-011)
    await expect(h.db.owner.$executeRaw`UPDATE domain_events SET "commandType" = 'x' WHERE "id" = ${events[0]!.id}::uuid`).rejects.toThrow();
  });

  it('[OFF-004] Wiederholung desselben Uploads wirkt nicht erneut', async () => {
    const r = await bridge.post('/sync/push', { journal: { fromSeq: 1, entries: [entry(1, e1), entry(2, e2)] }, audit: null, soldOut: [] });
    expect(r.body.journal).toEqual({ status: 'ok', ackUpToSeq: 2, applied: 0, skipped: 2 });
    expect(await h.db.owner.domainEvent.count({ where: { locationId: A().locationId } })).toBe(2);
  });

  it('[OFF-006] Lücke wird gemeldet, nicht überbrückt', async () => {
    const e = env({ type: 'order.setGuests', orderId, guestCount: 3 }, alex);
    const r = await bridge.post('/sync/push', { journal: { fromSeq: 5, entries: [entry(5, e)] }, audit: null, soldOut: [] });
    expect(r.body.journal).toEqual({ status: 'gap', ackUpToSeq: 2, expectedFromSeq: 3 });
  });

  it('[OFF-008][OFF-009] Abweichung: Konflikt mit Alarm, nur einmal angelegt, Klärung auditiert', async () => {
    const ok = env({ type: 'order.setGuests', orderId, guestCount: 4 }, alex);
    const bad = env({ type: 'order.addLine', orderId: randomUUID(), line: line(randomUUID()) }, alex); // unbekannte Bestellung
    const body = { journal: { fromSeq: 3, entries: [entry(3, ok), entry(4, bad)] }, audit: null, soldOut: [] };
    const r = await bridge.post('/sync/push', body);
    expect(r.body.journal).toMatchObject({ status: 'diverged', ackUpToSeq: 3, atSeq: 4 });
    expect((await h.db.owner.orderProjection.findUniqueOrThrow({ where: { id: orderId } })).guestCount).toBe(4);
    await bridge.post('/sync/push', { ...body, journal: { fromSeq: 4, entries: [entry(4, bad)] } });
    const conflicts = await owner.get('/sync/conflicts?open=true');
    expect(conflicts.body.items).toHaveLength(1);
    expect(conflicts.body.items[0]).toMatchObject({ kind: 'JOURNAL_DIVERGED', stream: 'journal', atSeq: 4 });
    expect(await h.db.owner.auditLog.count({ where: { tenantId: A().tenantId, action: 'sync.conflict.detected' } })).toBe(1);
    const id = conflicts.body.items[0].id as string;
    const res = await owner.post(`/sync/conflicts/${id}/resolve`, { resolution: 'Bridge neu eingerichtet (Test)' });
    expect(res.status).toBe(200);
    expect(res.body.resolvedAt).not.toBeNull();
    expect((await owner.post(`/sync/conflicts/${id}/resolve`, { resolution: 'nochmal' })).body.error.code).toBe('SYNC_CONFLICT_RESOLVED');
    expect(await h.db.owner.auditLog.count({ where: { tenantId: A().tenantId, action: 'sync.conflict.resolved' } })).toBe(1);
  });

  it('[OFF-021] ungültiger Befehl (Schema) gilt als Abweichung', async () => {
    const r = await bridge.post('/sync/push', { journal: { fromSeq: 4, entries: [entry(4, { eventId: randomUUID(), schemaVersion: 99, issuedAt: new Date().toISOString() })] }, audit: null, soldOut: [] });
    expect(r.body.journal).toMatchObject({ status: 'diverged', ackUpToSeq: 3, atSeq: 4 });
  });

  it('[OFF-005] Cloud-Zustand ist nach Neustart (leerer Cache) identisch', async () => {
    // Cache leeren wie nach einem Neustart: der Zustand wird aus domain_events neu aufgebaut
    (h.app.get(SyncService) as unknown as { journals: Map<string, unknown> }).journals.clear();
    const r = await bridge.post('/sync/push', { journal: { fromSeq: 1, entries: [entry(1, e1), entry(2, e2)] }, audit: null, soldOut: [] });
    expect(r.body.journal).toMatchObject({ status: 'ok', ackUpToSeq: 3, skipped: 2 });
  });
});

describe('[AUD-006] Audit der Bridge', () => {
  const a = (seq: number) => ({
    seq, at: new Date(Date.UTC(2026, 11, 20, 18, 0, seq)).toISOString(), deviceId: null, employeeId: null, approvedBy: null,
    action: 'product.soldout.changed', resourceType: 'product', resourceId: A().catalog!.productIds.SOUP!, before: { soldOut: false }, after: { soldOut: true }, reason: null, locationSeq: null,
  });

  it('[AUD-006] übernimmt mit ursprünglichem Zeitpunkt in eigener Kette, idempotent, ohne Lücken', async () => {
    const r = await bridge.post('/sync/push', { journal: null, audit: { fromSeq: 1, entries: [a(1), a(2)] }, soldOut: [] });
    expect(r.body.audit).toEqual({ status: 'ok', ackUpToSeq: 2, applied: 2, skipped: 0 });
    const rows = await h.db.owner.auditLog.findMany({ where: { tenantId: A().tenantId, source: 'bridge' }, orderBy: { seq: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.occurredAt.toISOString()).toBe(a(1).at);
    expect(rows[0]!.locationId).toBe(A().locationId);
    expect((await bridge.post('/sync/push', { journal: null, audit: { fromSeq: 1, entries: [a(1), a(2)] }, soldOut: [] })).body.audit).toEqual({ status: 'ok', ackUpToSeq: 2, applied: 0, skipped: 2 });
    expect((await bridge.post('/sync/push', { journal: null, audit: { fromSeq: 4, entries: [a(4)] }, soldOut: [] })).body.audit).toEqual({ status: 'gap', ackUpToSeq: 2, expectedFromSeq: 3 });
  });
});

describe('[CAT-012] „Ausverkauft“ von der Bridge', () => {
  it('[CAT-012] neuere Änderung gilt, ältere wird ignoriert; der Schnappschuss trägt den Zeitpunkt', async () => {
    const productId = A().catalog!.productIds.MOUSSE!;
    const by = await employee('Alex Service');
    const at1 = new Date(Date.now() - 60_000).toISOString();
    const r = await bridge.post('/sync/push', { journal: null, audit: null, soldOut: [{ productId, soldOut: true, changedAt: at1, changedBy: by }] });
    expect(r.body.soldOut).toEqual({ applied: 1, ignored: 0 });
    const older = await bridge.post('/sync/push', { journal: null, audit: null, soldOut: [{ productId, soldOut: false, changedAt: new Date(Date.now() - 120_000).toISOString(), changedBy: by }] });
    expect(older.body.soldOut).toEqual({ applied: 0, ignored: 1 });
    const md = (await bridge.get('/sync/master-data')).body.snapshot;
    expect(md.products.find((p: { id: string }) => p.id === productId)).toMatchObject({ soldOut: true, soldOutChangedAt: at1 });
  });
});

describe('[MON-005] Lebenszeichen und Übersicht', () => {
  it('[MON-005][MON-006][MON-007] Übersicht zeigt Rückstand, Drucker, Uhrabweichung und Alarm bei fehlender Meldung', async () => {
    const printerId = Object.values(A().floor!.printerIds)[0]!;
    const hb = await bridge.post('/sync/heartbeat', {
      bridgeTime: new Date(Date.now() + 1500).toISOString(), appVersion: '0.2.0', journalSeq: 7, cloudAckedSeq: 3, auditBacklog: 1, masterDataVersion: 2,
      printers: [{ printerId, state: 'ERROR', queued: 2, failed: 1, lastError: 'ECONNREFUSED' }],
    });
    expect(hb.status).toBe(200);
    expect(Math.abs(hb.body.clockSkewMs - 1500)).toBeLessThan(1000);
    const list = await owner.get('/sync/bridges');
    const b = list.body.items.find((x: { deviceId: string }) => x.deviceId === bridgeId);
    expect(b).toMatchObject({ stale: false, journalSeq: 7, cloudSeq: 3, backlog: 4, auditBacklog: 1, appVersion: '0.2.0', openConflicts: 0 });
    expect(b.printers[0]).toMatchObject({ printerId, state: 'ERROR', queued: 2 });
    await h.db.owner.$executeRaw`UPDATE bridge_heartbeats SET "lastSeenAt" = now() - interval '10 minutes' WHERE "deviceId" = ${bridgeId}::uuid`;
    const stale = (await owner.get('/sync/bridges')).body.items.find((x: { deviceId: string }) => x.deviceId === bridgeId);
    expect(stale.stale).toBe(true);
  });

  it('[TEN-002] Übersicht und Konflikte eines anderen Mandanten bleiben unsichtbar', async () => {
    const other = await h.login('owner@demo-isolation.example.com');
    expect((await other.get('/sync/bridges')).body.items).toEqual([]);
    expect((await other.get('/sync/conflicts')).body.items).toEqual([]);
  });
});
