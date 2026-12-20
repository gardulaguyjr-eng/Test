import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CatalogSeedResult, FloorSeedResult } from '@boho/database';
import { createHarness, type Client, type Harness } from './test/harness.js';

/**
 * Modul 2.3 – Tischplan, Produktionsstationen und Drucker (TST-044). Die automatische Matrix
 * (401/403/400/fremder Mandant 404) deckt matrix.int.test.ts für alle Routen ab.
 */
let h: Harness;
let owner: Client;
let manager: Client;
let host: Client;
let cat: CatalogSeedResult;
let fl: FloorSeedResult;
let locationId: string;
let foreignArea: string;
let foreignPrinter: string;

const t = (s: string) => ({ fr: `${s} FR`, de: `${s} DE`, en: `${s} EN` });

beforeAll(async () => {
  h = await createHarness('boho_test_api_floor');
  owner = await h.login('owner@demo-bistro.example.com');
  manager = await h.login('manager@demo-bistro.example.com');
  host = await h.login('host@demo-bistro.example.com');
  const A = h.seed.tenants['demo-bistro']!;
  cat = A.catalog!;
  fl = A.floor!;
  locationId = A.locationId;
  const B = h.seed.tenants['demo-isolation']!;
  foreignArea = Object.values(B.floor!.areaIds)[0]!;
  foreignPrinter = Object.values(B.floor!.printerIds)[0]!;
}, 120_000);

afterAll(async () => {
  await h?.close();
});

const auditActions = async (resourceType: string, resourceId: string) =>
  (await owner.get(`/history/${resourceType}/${resourceId}`)).body.items.map((e: { action: string }) => e.action);

const newArea = async (name: string) => {
  const res = await owner.post('/floor/areas', { locationId, name: t(name), type: 'GARDEN', capacity: 20, weatherDependent: true });
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number };
};
const newTable = async (areaId: string, name: string, extra: Record<string, unknown> = {}) => {
  const res = await owner.post('/floor/tables', { areaId, name, seatsMin: 2, seatsMax: 4, shape: 'SQUARE', x: 10, y: 10, width: 80, height: 80, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number };
};

describe('[TST-044] [TBL-001] Bereiche', () => {
  it('[TBL-001] Seed-Bereiche mit Typ, Kapazität und Wetterabhängigkeit; Summe der Tischplätze', async () => {
    const res = await manager.get(`/floor/areas?locationId=${locationId}`);
    expect(res.status).toBe(200);
    const terrace = res.body.items.find((a: { id: string }) => a.id === fl.areaIds.TERRACE);
    expect(terrace).toMatchObject({ type: 'TERRACE', weatherDependent: true, tableSeatsMax: 16 });
  });

  it('[TBL-001] [DB-008] Bereich ändern mit Version; veraltete Version 409', async () => {
    const a = await newArea('Jardin');
    const ok = await owner.send('patch', `/floor/areas/${a.id}`, { version: a.version, capacity: 30 });
    expect(ok.status).toBe(200);
    expect(ok.body.capacity).toBe(30);
    const stale = await owner.send('patch', `/floor/areas/${a.id}`, { version: a.version, capacity: 31 });
    expect(stale.status).toBe(409);
  });

  it('[TBL-001] [GEN-006] Bereich mit aktiven Tischen lässt sich nicht archivieren', async () => {
    const a = await newArea('Lounge');
    const tb = await newTable(a.id, 'L1');
    const blocked = await owner.send('patch', `/floor/areas/${a.id}`, { version: a.version, archived: true });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('AREA_NOT_EMPTY');
    expect((await owner.send('patch', `/floor/tables/${tb.id}`, { version: tb.version, archived: true })).status).toBe(200);
    const done = await owner.send('patch', `/floor/areas/${a.id}`, { version: a.version, archived: true });
    expect(done.status).toBe(200);
    expect(done.body.archived).toBe(true);
  });

  it('[TEN-001] Bereich an einem fremden Standort wird abgelehnt', async () => {
    const B = h.seed.tenants['demo-isolation']!;
    const res = await owner.post('/floor/areas', { locationId: B.locationId, name: t('X'), type: 'INDOOR', capacity: 1 });
    expect([400, 404]).toContain(res.status);
  });
});

describe('[TST-044] [TBL-002] [TBL-003] Tische und Tischplan-Editor', () => {
  it('[TBL-003] Tisch mit Attributen; Name je Standort eindeutig (ohne Groß-/Kleinschreibung)', async () => {
    const a = await newArea('Patio');
    const tb = await newTable(a.id, 'P1', { accessible: true, strollerOk: true, priority: 7, onlineBookable: false });
    const res = await manager.get(`/floor/tables?areaId=${a.id}`);
    expect(res.body.items.find((x: { id: string }) => x.id === tb.id)).toMatchObject({ accessible: true, strollerOk: true, priority: 7, onlineBookable: false, locationId });
    const dup = await owner.post('/floor/tables', { areaId: fl.areaIds.HALL, name: 'p1', seatsMin: 1, seatsMax: 2, shape: 'ROUND', x: 0, y: 0, width: 80, height: 80 });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('TABLE_NAME_TAKEN');
  });

  it('[TBL-003] [GEN-006] archivierter Name ist wieder frei (Teilindex)', async () => {
    const a = await newArea('Coin');
    const tb = await newTable(a.id, 'C9');
    await owner.send('patch', `/floor/tables/${tb.id}`, { version: tb.version, archived: true });
    await newTable(a.id, 'C9');
  });

  it('[TBL-002] ungültige Platzspanne wird abgelehnt', async () => {
    const res = await owner.post('/floor/tables', { areaId: fl.areaIds.HALL, name: 'Z1', seatsMin: 6, seatsMax: 2, shape: 'ROUND', x: 0, y: 0, width: 80, height: 80 });
    expect(res.status).toBe(400);
    const tableId = fl.tableIds['1']!;
    const cur = (await owner.get(`/floor/tables?areaId=${fl.areaIds.HALL}`)).body.items.find((x: { id: string }) => x.id === tableId);
    const patch = await owner.send('patch', `/floor/tables/${tableId}`, { version: cur.version, seatsMin: 9 });
    expect(patch.status).toBe(400);
  });

  it('[TBL-002] Tisch in einen Bereich eines fremden Mandanten verschieben: abgelehnt', async () => {
    const a = await newArea('Move');
    const tb = await newTable(a.id, 'M1');
    const res = await owner.send('patch', `/floor/tables/${tb.id}`, { version: tb.version, areaId: foreignArea });
    expect([400, 404]).toContain(res.status);
  });

  it('[TBL-002] [AUD-004] Positionen gesammelt speichern; eine veraltete Version verwirft alles', async () => {
    const a = await newArea('Editor');
    const t1 = await newTable(a.id, 'E1');
    const t2 = await newTable(a.id, 'E2');
    const ok = await manager.send('put', `/floor/areas/${a.id}/layout`, {
      tables: [
        { id: t1.id, version: t1.version, x: 100, y: 120, width: 90, height: 90, rotation: 45 },
        { id: t2.id, version: t2.version, x: 300, y: 120, width: 160, height: 80, rotation: 0 },
      ],
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const e1 = ok.body.items.find((x: { id: string }) => x.id === t1.id);
    expect(e1).toMatchObject({ x: 100, y: 120, rotation: 45, version: t1.version + 1 });
    expect(await auditActions('area', a.id)).toContain('area.layout_changed');
    const stale = await manager.send('put', `/floor/areas/${a.id}/layout`, {
      tables: [
        { id: t1.id, version: t1.version + 1, x: 5, y: 5, width: 90, height: 90, rotation: 0 },
        { id: t2.id, version: t2.version, x: 5, y: 5, width: 90, height: 90, rotation: 0 },
      ],
    });
    expect(stale.status).toBe(409);
    const after = (await manager.get(`/floor/tables?areaId=${a.id}`)).body.items.find((x: { id: string }) => x.id === t1.id);
    expect(after).toMatchObject({ x: 100, y: 120 }); // nichts teilweise gespeichert
  });

  it('[TBL-002] Layout: Tisch aus anderem Bereich oder doppelt wird abgelehnt', async () => {
    const a = await newArea('Editor2');
    const t1 = await newTable(a.id, 'F1');
    const other = await owner.send('put', `/floor/areas/${a.id}/layout`, { tables: [{ id: fl.tableIds['1']!, version: 1, x: 0, y: 0, width: 80, height: 80, rotation: 0 }] });
    expect(other.status).toBe(400);
    const row = { id: t1.id, version: t1.version, x: 0, y: 0, width: 80, height: 80, rotation: 0 };
    expect((await owner.send('put', `/floor/areas/${a.id}/layout`, { tables: [row, row] })).status).toBe(400);
  });

  it('[PERM-001] Host darf den Tischplan weder lesen noch ändern', async () => {
    expect((await host.get('/floor/areas')).status).toBe(403);
    expect((await host.post('/floor/tables', {})).status).toBe(403);
  });
});

describe('[TST-044] [TBL-004] Tischkombinationen', () => {
  it('[TBL-004] Seed-Kombination mit eigener Platzspanne', async () => {
    const res = await manager.get('/floor/combinations');
    const c = res.body.items.find((x: { id: string }) => x.id === fl.combinationIds['4+5']);
    expect(c).toMatchObject({ seatsMin: 5, seatsMax: 8 });
    expect(c.tableIds.sort()).toEqual([fl.tableIds['4'], fl.tableIds['5']].sort());
  });

  it('[TBL-004] doppelte, archivierte oder fremde Tische werden abgelehnt', async () => {
    const a = await newArea('Combo');
    const t1 = await newTable(a.id, 'K1');
    const t2 = await newTable(a.id, 'K2');
    const dup = await owner.post('/floor/combinations', { locationId, name: 'K1+K1', tableIds: [t1.id, t1.id], seatsMin: 2, seatsMax: 6 });
    expect(dup.status).toBe(400);
    const foreign = await owner.post('/floor/combinations', { locationId, name: 'K1+F', tableIds: [t1.id, (h.seed.tenants['demo-isolation']!.floor!.tableIds['1'])!], seatsMin: 2, seatsMax: 6 });
    expect(foreign.status).toBe(400);
    await owner.send('patch', `/floor/tables/${t2.id}`, { version: t2.version, archived: true });
    const archived = await owner.post('/floor/combinations', { locationId, name: 'K1+K2', tableIds: [t1.id, t2.id], seatsMin: 2, seatsMax: 6 });
    expect(archived.status).toBe(400);
    expect(archived.body.error.code).toBe('TABLE_COMBINATION_INVALID');
  });

  it('[TBL-004] Tisch in aktiver Kombination kann nicht archiviert werden; Kombination ändern ersetzt Tische', async () => {
    const a = await newArea('Combo2');
    const t1 = await newTable(a.id, 'J1');
    const t2 = await newTable(a.id, 'J2');
    const t3 = await newTable(a.id, 'J3');
    const c = await owner.post('/floor/combinations', { locationId, name: 'J1+J2', tableIds: [t1.id, t2.id], seatsMin: 4, seatsMax: 8 });
    expect(c.status).toBe(201);
    const blocked = await owner.send('patch', `/floor/tables/${t1.id}`, { version: t1.version, archived: true });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('TABLE_COMBINATION_INVALID');
    const upd = await owner.send('patch', `/floor/combinations/${c.body.id}`, { version: c.body.version, tableIds: [t2.id, t3.id], name: 'J2+J3' });
    expect(upd.status).toBe(200);
    expect(upd.body.tableIds.sort()).toEqual([t2.id, t3.id].sort());
    expect((await owner.send('patch', `/floor/tables/${t1.id}`, { version: t1.version, archived: true })).status).toBe(200);
    const dupName = await owner.post('/floor/combinations', { locationId, name: 'j2+j3', tableIds: [t2.id, t3.id], seatsMin: 4, seatsMax: 8 });
    expect(dupName.status).toBe(409);
  });
});

describe('[TST-044] [PRT-006] [PRT-007] [PRT-019] Produktionsstationen und Routen', () => {
  it('[PRT-006] Seed: Bar druckt auf der Terrasse auf einem eigenen Drucker', async () => {
    const res = await owner.get('/stations');
    const bar = res.body.items.find((s: { key: string }) => s.key === 'bar');
    expect(bar.routes).toEqual(
      expect.arrayContaining([
        { printerId: fl.printerIds.BAR, areaId: null, locationId },
        { printerId: fl.printerIds.TERRACE_BAR, areaId: fl.areaIds.TERRACE, locationId },
      ]),
    );
  });

  it('[PRT-007] [PRT-019] Station mit Ausgabe und Bonart; Schlüssel eindeutig', async () => {
    const res = await owner.post('/stations', { key: 'cold', name: t('Kalt'), type: 'COLD', output: 'BOTH', ticketMode: 'SINGLE' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ output: 'BOTH', ticketMode: 'SINGLE', routes: [] });
    const dup = await owner.post('/stations', { key: 'cold', name: t('Kalt2'), type: 'COLD' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CATALOG_KEY_TAKEN');
  });

  it('[PRT-006] [AUD-004] Routen ersetzen: doppelte Standardroute, fremder Drucker abgelehnt; gültige auditiert', async () => {
    const s = (await owner.post('/stations', { key: 'pass', name: t('Pass'), type: 'PASS' })).body;
    const twice = await owner.send('put', `/stations/${s.id}/routes`, { version: s.version, routes: [{ printerId: fl.printerIds.KITCHEN }, { printerId: fl.printerIds.BAR }] });
    expect(twice.status).toBe(400);
    expect(twice.body.error.code).toBe('STATION_ROUTE_INVALID');
    const foreign = await owner.send('put', `/stations/${s.id}/routes`, { version: s.version, routes: [{ printerId: foreignPrinter }] });
    expect(foreign.status).toBe(400);
    const ok = await owner.send('put', `/stations/${s.id}/routes`, { version: s.version, routes: [{ printerId: fl.printerIds.KITCHEN }, { printerId: fl.printerIds.BAR, areaId: fl.areaIds.VERANDA }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.routes).toHaveLength(2);
    expect(ok.body.version).toBe(s.version + 1);
    expect(await auditActions('production_station', s.id)).toContain('production_station.routes_changed');
    const stale = await owner.send('put', `/stations/${s.id}/routes`, { version: s.version, routes: [] });
    expect(stale.status).toBe(409);
  });

  it('[PERM-001] Manager darf Stationen lesen, aber nicht ändern (settings.edit)', async () => {
    expect((await manager.get('/stations')).status).toBe(200);
    expect((await manager.post('/stations', { key: 'x-test', name: t('X'), type: 'OTHER' })).status).toBe(403);
    expect((await manager.get('/printers')).status).toBe(403);
  });
});

describe('[TST-044] [PRT-001] [PRT-005] [PRT-016] [PRT-021] Drucker', () => {
  it('[PRT-001] [PRT-016] [PRT-017] [PRT-021] Drucker per IP mit Standardwerten', async () => {
    const res = await owner.post('/printers', { locationId, name: 'Dessert (fictif)', host: '192.0.2.20' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ port: 9100, codePage: 'CP858', paperWidthMm: 80, fallbackPrinterId: null, active: true });
  });

  it('[SEC-009] Host darf keine URL und kein Pfad sein', async () => {
    for (const bad of ['http://192.0.2.1', '192.0.2.1/x', '192.0.2.1:9100', '-printer', 'a b']) {
      expect((await owner.post('/printers', { locationId, name: 'Bad', host: bad })).status, bad).toBe(400);
    }
  });

  it('[PRT-005] Ersatzdrucker: Schleife, sich selbst und fremder Drucker abgelehnt', async () => {
    const p1 = (await owner.post('/printers', { locationId, name: 'A (fictif)', host: '192.0.2.30' })).body;
    const r2 = await owner.post('/printers', { locationId, name: 'B (fictif)', host: '192.0.2.31', fallbackPrinterId: p1.id });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    const p2 = r2.body;
    expect(p2.fallbackPrinterId).toBe(p1.id);
    const loop = await owner.send('patch', `/printers/${p1.id}`, { version: p1.version, fallbackPrinterId: p2.id });
    expect(loop.status).toBe(400);
    expect(loop.body.error.code).toBe('PRINTER_FALLBACK_INVALID');
    const self = await owner.send('patch', `/printers/${p1.id}`, { version: p1.version, fallbackPrinterId: p1.id });
    expect(self.status).toBe(400);
    const foreign = await owner.send('patch', `/printers/${p1.id}`, { version: p1.version, fallbackPrinterId: foreignPrinter });
    expect(foreign.status).toBe(400);
  });

  it('[PRT-006] [GEN-006] genutzter Drucker kann nicht archiviert werden', async () => {
    const list = (await owner.get('/printers')).body.items;
    const kitchen = list.find((p: { id: string }) => p.id === fl.printerIds.KITCHEN);
    const res = await owner.send('patch', `/printers/${kitchen.id}`, { version: kitchen.version, archived: true });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STATION_ROUTE_INVALID');
  });
});

describe('[TST-044] [CAT-013] [CAT-009] [CAT-016] Verknüpfung mit dem Katalog', () => {
  it('[CAT-013] Artikel einer aktiven Station zuordnen; archivierte Station abgelehnt', async () => {
    const soup = (await owner.get(`/catalog/products/${cat.productIds.SOUP}`)).body;
    expect(soup.productionStationId).toBe(fl.stationIds.kitchen);
    const s = (await owner.post('/stations', { key: 'old', name: t('Alt'), type: 'OTHER' })).body;
    await owner.send('patch', `/stations/${s.id}`, { version: s.version, archived: true });
    const res = await owner.send('patch', `/catalog/products/${soup.id}`, { version: soup.version, productionStationId: s.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CATALOG_REFERENCE_INVALID');
  });

  it('[CAT-009] Preisliste je Bereich: Terrasse im Seed, fremder Bereich abgelehnt', async () => {
    const lists = (await owner.get('/catalog/price-lists')).body.items;
    expect(lists.find((l: { name: string }) => l.name === 'Terrasse').areaIds).toEqual([fl.areaIds.TERRACE]);
    const res = await owner.post('/catalog/price-lists', { name: 'Fremd', areaIds: [foreignArea] });
    expect(res.status).toBe(400);
  });

  it('[CAT-016] Tastenlayout einem Bereich zuordnen', async () => {
    const res = await owner.post('/catalog/pos-layouts', { name: 'Terrasse', areaId: fl.areaIds.TERRACE, pages: [{ name: t('Getränke'), tiles: [] }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.areaId).toBe(fl.areaIds.TERRACE);
  });

  it('[GEN-007] Änderungsverlauf für Tische ist abrufbar', async () => {
    const res = await manager.get(`/history/table/${fl.tableIds['1']}`);
    expect(res.status).toBe(200);
  });

  it('[TST-046] [PRT-012] [PRT-016] [PRT-017] Testseite als Vorschau in Codepage und Papierbreite des Druckers', async () => {
    const res = await owner.get(`/printers/${fl.printerIds.KITCHEN}/test-page?locale=de`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ codePage: 'CP858', paperWidthMm: 80, columns: 48 });
    expect(res.body.preview).toContain('TESTSEITE');
    expect(res.body.preview).toContain('192.0.2.10:9100');
    expect(res.body.preview).toContain('àâäæçéèêëîïôöoeùûüÿ'); // œ ist in CP858 nicht enthalten → oe
    expect(res.body.preview).toContain('1234567890'.repeat(4) + '12345678');
    expect((await owner.get(`/printers/${foreignPrinter}/test-page`)).status).toBe(404);
    expect((await host.get(`/printers/${fl.printerIds.KITCHEN}/test-page`)).status).toBe(403);
  });
});
