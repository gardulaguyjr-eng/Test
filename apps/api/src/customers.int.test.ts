import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDevice } from '@boho/test-utils';
import { masterDataSnapshotSchema } from '@boho/validation';
import { Client, createHarness, type Harness } from './test/harness.js';

/**
 * Modul 3.8a – Firmenkunden und Belegvorlage (TST-063): Anlage, Berichtigung, Archivieren, Suche,
 * Rechte, Mandantentrennung, Datenminimierung im Audit und in den Stammdaten der Bridge.
 */
let h: Harness;
let owner: Client;
let compta: Client;
let isoOwner: Client;
const A = () => h.seed.tenants['demo-bistro']!;

const firma = { name: 'Firma Beispiel SA', addressLines: ['2, place Démo', 'L-0000 Démoville'], vatNumber: 'lu 11.11.11.11', extra: { rcs: 'B000000' }, email: 'compta@firma.example.com', locale: 'de', note: 'Rechnung per Post' };

beforeAll(async () => {
  h = await createHarness('boho_test_api_customers');
  owner = await h.login('owner@demo-bistro.example.com');
  compta = await h.login('compta@demo-bistro.example.com');
  isoOwner = await h.login('owner@demo-isolation.example.com');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[TST-063] [GST-008] [INV-007] Firmenkunden', () => {
  it('[GST-008] anlegen mit Anschrift und MwSt.-Nummer (normalisiert); Audit ohne E-Mail und Notiz', async () => {
    const r = await owner.post('/customers', firma);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: 'Firma Beispiel SA', vatNumber: 'LU11111111', extra: { rcs: 'B000000' }, locale: 'de', archived: false, version: 1 });
    const audit = await h.db.owner.auditLog.findFirstOrThrow({ where: { resourceId: r.body.id, action: 'business_customer.created' } });
    expect(audit.after).toMatchObject({ name: 'Firma Beispiel SA', hasEmail: true, hasNote: true });
    expect(JSON.stringify(audit.after)).not.toContain('firma.example.com');
    expect(JSON.stringify(audit.after)).not.toContain('per Post');
  });

  it('[INV-007] ohne Anschrift oder mit ungültiger MwSt.-Nummer abgelehnt', async () => {
    expect((await owner.post('/customers', { ...firma, addressLines: [] })).status).toBe(400);
    expect((await owner.post('/customers', { ...firma, vatNumber: 'X' })).status).toBe(400);
    expect((await owner.post('/customers', { ...firma, extra: { 'not-a-key': 'x' } })).status).toBe(400);
  });

  it('[GST-008] [DB-008] berichtigen mit Versionsprüfung, archivieren statt löschen, Suche nach Name und MwSt.-Nummer', async () => {
    const c = (await owner.post('/customers', { ...firma, name: 'Société Démo SARL', vatNumber: 'LU22222222' })).body;
    const u = await owner.send('patch', `/customers/${c.id}`, { version: 1, addressLines: ['3, avenue Démo'], email: null });
    expect(u.body).toMatchObject({ addressLines: ['3, avenue Démo'], email: null, version: 2 });
    expect((await owner.send('patch', `/customers/${c.id}`, { version: 1, name: 'Alt' })).body.error.code).toBe('CONFLICT_VERSION');
    expect((await owner.get('/customers?q=société')).body.items.map((x: { id: string }) => x.id)).toContain(c.id);
    expect((await owner.get('/customers?q=lu 2222')).body.items.map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect((await owner.send('patch', `/customers/${c.id}`, { version: 2, archived: true })).body.archived).toBe(true);
    expect((await owner.get('/customers?q=société')).body.items).toHaveLength(0);
    expect((await owner.get('/customers?q=société&archived=true')).body.items.map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(await h.db.owner.businessCustomer.count({ where: { id: c.id } })).toBe(1);
  });

  it('[PERM-001] Buchhaltung liest, legt aber nicht an; anderer Mandant sieht nichts', async () => {
    const c = (await owner.post('/customers', { ...firma, name: 'Lesbar SA' })).body;
    expect((await compta.get(`/customers/${c.id}`)).status).toBe(200);
    expect((await compta.post('/customers', firma)).status).toBe(403);
    expect((await compta.send('patch', `/customers/${c.id}`, { version: 1, name: 'X' })).status).toBe(403);
    expect((await isoOwner.get(`/customers/${c.id}`)).status).toBe(404);
    expect((await isoOwner.send('patch', `/customers/${c.id}`, { version: 1, name: 'X' })).status).toBe(404);
    expect((await isoOwner.get('/customers?q=Lesbar')).body.items).toHaveLength(0);
  });

  it('[SEC-014] die Datenbank erlaubt kein Löschen', async () => {
    const c = (await owner.post('/customers', { ...firma, name: 'Bleibt SA' })).body;
    await expect(h.db.app.$executeRaw`DELETE FROM business_customers WHERE id = ${c.id}::uuid`).rejects.toThrow(/permission denied/);
  });
});

describe('[TST-063] [GST-008] [INV-006] Stammdaten der Bridge', () => {
  it('[GST-008] aktive Firmenkunden ohne E-Mail und Notiz; Pflichtangaben der Belegvorlage', async () => {
    const code = await owner.post('/devices/pairing-codes', { locationId: A().locationId, type: 'BRIDGE', name: 'Bridge Kunden' });
    const dev = createTestDevice();
    const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.3.0' });
    const t = await h.client().post('/devices/token', { deviceId: p.body.deviceId, assertion: await dev.assertion(p.body.deviceId) });
    const bridge = h.client();
    bridge.bearer = t.body.accessToken;
    const active = (await owner.post('/customers', { ...firma, name: 'Aktiv SA' })).body;
    const r = await bridge.get('/sync/master-data');
    expect(r.status).toBe(200);
    const md = masterDataSnapshotSchema.parse(r.body.snapshot);
    expect(md.finance?.invoiceRules).toEqual({ issuer: ['name', 'address', 'vatNumber'], customer: ['name', 'address'] });
    const mine = md.finance?.customers?.find((c) => c.id === active.id);
    expect(mine).toEqual({ id: active.id, name: 'Aktiv SA', addressLines: firma.addressLines, vatNumber: 'LU11111111', extra: { rcs: 'B000000' }, locale: 'de' });
    expect(JSON.stringify(md.finance?.customers)).not.toContain('firma.example.com');
    expect(md.finance?.customers?.some((c) => c.name === 'Société Démo SARL')).toBe(false);
  });
});
