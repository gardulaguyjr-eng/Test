import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CatalogSeedResult } from '@boho/database';
import { withTenant } from '@boho/database';
import { createHarness, type Client, type Harness } from './test/harness.js';
import { PNG } from './test/fixtures.js';
import { writeExportFile } from './modules/catalog/import/format.js';

/**
 * Modul 2.4–2.5 – Uploads und Katalog-Import/-Export (TST-045). Die automatische Matrix
 * (401/403/400/fremder Mandant 404) deckt matrix.int.test.ts ab.
 */
let h: Harness;
let owner: Client;
let manager: Client;
let compta: Client;
let cat: CatalogSeedResult;
let tenantId: string;

beforeAll(async () => {
  h = await createHarness('boho_test_api_files');
  owner = await h.login('owner@demo-bistro.example.com');
  manager = await h.login('manager@demo-bistro.example.com');
  compta = await h.login('compta@demo-bistro.example.com');
  const A = h.seed.tenants['demo-bistro']!;
  cat = A.catalog!;
  tenantId = A.tenantId;
}, 120_000);

afterAll(async () => {
  await h?.close();
});

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const auditActions = async (resourceType: string, resourceId: string) =>
  withTenant(h.db.app, tenantId, async (tx) => (await tx.auditLog.findMany({ where: { resourceType, resourceId }, select: { action: true, reason: true } })));
const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(';')).join('\r\n'), 'utf8');

describe('[TST-045] [SEC-011] Datei-Uploads', () => {
  it('[SEC-011] [AUD-004] PNG hochladen und als Anhang mit Schutz-Headern ausliefern', async () => {
    const up = await manager.upload('/files?purpose=PRODUCT_IMAGE&name=burger.png', PNG);
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ purpose: 'PRODUCT_IMAGE', mimeType: 'image/png', sizeBytes: PNG.length, originalName: 'burger.png', archived: false });
    const dl = await manager.download(`/files/${up.body.id}/content`);
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    expect(dl.headers['content-type']).toBe('image/png');
    expect(dl.headers['content-disposition']).toBe(`attachment; filename="${up.body.id}.png"`);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['content-security-policy']).toContain('sandbox');
    expect((await auditActions('file', up.body.id)).map((a) => a.action)).toContain('file.uploaded');
    // gleiche Datei erneut (z. B. nach Netzwerkfehler): kein zweiter Datensatz
    const again = await manager.upload('/files?purpose=PRODUCT_IMAGE', PNG);
    expect(again.body.id).toBe(up.body.id);
  });

  it('[SEC-011] Inhalt entscheidet, nicht Name oder Content-Type: SVG/HTML werden abgelehnt', async () => {
    const svg = await manager.upload('/files?purpose=PRODUCT_IMAGE&name=bild.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
    expect(svg.status).toBe(415);
    expect(svg.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const json = await manager.post('/files?purpose=PRODUCT_IMAGE', { a: 1 });
    expect(json.status).toBe(400);
    const big = await manager.upload('/files?purpose=PRODUCT_IMAGE', Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]));
    expect(big.status).toBe(413);
    const badName = await manager.upload('/files?purpose=PRODUCT_IMAGE&name=..%2F..%2Fetc', PNG);
    expect(badName.status).toBe(400);
  });

  it('[SEC-011] [SEC-019] Virenfund: abgelehnt, Nachweis ohne Inhalt, nicht abrufbar', async () => {
    const infected = Buffer.concat([PNG, Buffer.from(EICAR)]);
    const res = await manager.upload('/files?purpose=PRODUCT_IMAGE', infected);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('FILE_REJECTED');
    const row = await withTenant(h.db.app, tenantId, (tx) => tx.storedFile.findFirstOrThrow({ where: { status: 'REJECTED' } }));
    expect(row).toMatchObject({ storageKey: null, scanEngine: 'test', scanSignature: 'EICAR' });
    expect((await auditActions('file', row.id)).map((a) => a.action)).toEqual(['file.rejected']);
    expect((await manager.download(`/files/${row.id}/content`)).status).toBe(404);
    expect((await manager.get(`/files/${row.id}`)).status).toBe(404);
  });

  it('[SEC-011] [CAT-002] Artikelbild setzen; archivierte Datei nicht verwendbar; genutzte Datei nicht archivierbar', async () => {
    const img = (await manager.upload('/files?purpose=PRODUCT_IMAGE', Buffer.concat([PNG, Buffer.from('v2')]))).body;
    const soup = (await manager.get(`/catalog/products/${cat.productIds.SOUP}`)).body;
    const set = await manager.send('patch', `/catalog/products/${soup.id}`, { version: soup.version, imageFileId: img.id });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.imageFileId).toBe(img.id);
    const inUse = await manager.send('patch', `/files/${img.id}`, { version: img.version, archived: true });
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('FILE_IN_USE');
    const other = (await manager.upload('/files?purpose=PRODUCT_IMAGE', Buffer.concat([PNG, Buffer.from('v3')]))).body;
    expect((await manager.send('patch', `/files/${other.id}`, { version: other.version, archived: true })).status).toBe(200);
    const rejected = await manager.send('patch', `/catalog/products/${soup.id}`, { version: set.body.version, imageFileId: other.id });
    expect(rejected.status).toBe(400);
    expect((await manager.download(`/files/${other.id}/content`)).status).toBe(404);
  });

  it('[PERM-001] Buchhaltung darf nicht hochladen; Logo erfordert settings.edit', async () => {
    expect((await compta.upload('/files?purpose=PRODUCT_IMAGE', PNG)).status).toBe(403);
    expect((await manager.upload('/files?purpose=LOGO', PNG)).status).toBe(403);
    expect((await owner.upload('/files?purpose=LOGO', PNG)).status).toBe(201);
  });
});

describe('[TST-045] [SEC-011] Scanner nicht erreichbar', () => {
  it('[SEC-011] ohne Scan keine Freigabe: 503, nichts gespeichert', async () => {
    const down = await createHarness('boho_test_api_files_down', { fileScanner: { engine: 'clamav', scan: () => Promise.reject(new Error('clamav_unavailable')) } });
    try {
      const m = await down.login('manager@demo-bistro.example.com');
      const res = await m.upload('/files?purpose=PRODUCT_IMAGE', PNG);
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('FILE_SCAN_UNAVAILABLE');
      expect(await withTenant(down.db.app, down.seed.tenants['demo-bistro']!.tenantId, (tx) => tx.storedFile.count())).toBe(0);
    } finally {
      await down.close();
    }
  }, 120_000);
});

describe('[TST-045] [GEN-008] [CAT-019] [MIG-007] [MIG-008] Katalog-Import und -Export', () => {
  it('[CAT-019] [MIG-008] Export erneut importieren: nur „unverändert“, Übernahme ändert nichts', async () => {
    const exp = await manager.download('/catalog/export?format=csv');
    expect(exp.status).toBe(200);
    expect(exp.headers['content-disposition']).toMatch(/^attachment; filename="catalog-\d{4}-\d{2}-\d{2}\.csv"$/);
    const text = (exp.body as Buffer).toString('utf8');
    expect(text.startsWith('\ufeffsku;type;category;')).toBe(true);
    expect(text).toContain('DEMO-BURGER');
    expect(text).not.toContain('DEMO-MENU'); // Menüs sind nicht Teil des Austauschformats
    const pre = await manager.upload('/catalog/imports?format=csv&name=export.csv', exp.body as Buffer);
    expect(pre.status, JSON.stringify(pre.body)).toBe(201);
    expect(pre.body.summary).toMatchObject({ create: 0, update: 0, error: 0, fileErrors: [] });
    expect(pre.body.summary.unchanged).toBe(pre.body.summary.rows);
    const applied = await manager.post(`/catalog/imports/${pre.body.id}/apply`, { version: pre.body.version });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body.status).toBe('APPLIED');
  });

  it('[GEN-008] [MIG-007] [AUD-004] Vorschau ändert nichts; Übernahme legt an, ändert, auditiert mit Lauf-ID; Wiederholung ist leer', async () => {
    const file = csv([
      ['sku', 'category', 'name_fr', 'name_de', 'name_en', 'kitchen_name', 'tax_class', 'allergens', 'price:Standard', 'price:Take-away'],
      ['IMP-TART', 'Desserts > Tartes', 'Tarte aux pommes', 'Apfelkuchen', 'Apple pie', 'TARTE', 'food', 'gluten,eggs', '6,50', '5,90'],
      ['DEMO-SOUP', '', '', 'Tagessuppe (neu)', '', '', '', '', '8.20', ''],
    ]);
    const pre = await manager.upload('/catalog/imports?format=csv&name=neu.csv', file);
    expect(pre.status, JSON.stringify(pre.body)).toBe(201);
    expect(pre.body.summary).toMatchObject({ rows: 2, create: 1, update: 1, error: 0, newCategories: ['Desserts > Tartes'] });
    expect(pre.body.summary.priceTotals.Standard).toEqual({ count: 2, sumCents: 1470 });
    const soupRow = pre.body.rows.find((r: { key: string }) => r.key === 'DEMO-SOUP');
    expect(Object.keys(soupRow.changes).sort()).toEqual(['name_de', 'price:Standard']);
    // vor der Übernahme unverändert
    expect((await manager.get('/catalog/products?q=IMP-TART')).body.items).toHaveLength(0);

    const applied = await manager.post(`/catalog/imports/${pre.body.id}/apply`, { version: pre.body.version });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    const tart = (await manager.get('/catalog/products?q=IMP-TART')).body.items[0];
    expect(tart).toMatchObject({ kitchenName: 'TARTE', allergenKeys: ['eggs', 'gluten'], type: 'SIMPLE' });
    const soup = (await manager.get(`/catalog/products/${cat.productIds.SOUP}`)).body;
    expect(soup.name.de).toBe('Tagessuppe (neu)');
    const std = (await manager.get(`/catalog/price-lists/${cat.priceListIds.STANDARD}/items`)).body.items;
    expect(std.find((i: { productId: string }) => i.productId === soup.id).priceCents).toBe(820);
    expect(std.find((i: { productId: string }) => i.productId === tart.id).priceCents).toBe(650);
    const audits = await auditActions('product', tart.id);
    expect(audits).toEqual([{ action: 'product.created', reason: `import:${pre.body.id}` }]);
    expect((await auditActions('price_list', cat.priceListIds.STANDARD!)).some((a) => a.action === 'price.changed' && a.reason === `import:${pre.body.id}`)).toBe(true);
    expect((await auditActions('import_run', pre.body.id)).map((a) => a.action)).toEqual(['catalog.import.previewed', 'catalog.import.applied']);

    // gleiche Datei noch einmal: idempotent (MIG-008)
    const again = await manager.upload('/catalog/imports?format=csv', file);
    expect(again.body.summary).toMatchObject({ create: 0, update: 0, unchanged: 2, newCategories: [] });
    // derselbe Lauf kann nicht zweimal übernommen werden
    const twice = await manager.post(`/catalog/imports/${pre.body.id}/apply`, { version: applied.body.version });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('IMPORT_NOT_PENDING');
  });

  it('[GEN-008] Datei mit Fehlern: Fehlerprotokoll je Zeile, Übernahme abgelehnt, Verwerfen möglich', async () => {
    const pre = await manager.upload('/catalog/imports?format=csv', csv([['sku', 'name_fr', 'tax_class', 'price:Standard'], ['DEMO-BURGER', 'Burger', 'unbekannt', 'zwölf'], ['NEU-1', 'X', 'food', '']]));
    expect(pre.status).toBe(201);
    expect(pre.body.summary.error).toBe(2);
    const burger = pre.body.rows.find((r: { key: string }) => r.key === 'DEMO-BURGER');
    expect(burger.errors).toEqual(expect.arrayContaining([{ column: 'tax_class', code: 'unknown' }, { column: 'price:Standard', code: 'money_invalid' }]));
    const errOnly = await manager.get(`/catalog/imports/${pre.body.id}?action=ERROR`);
    expect(errOnly.body.rows).toHaveLength(2);
    const apply = await manager.post(`/catalog/imports/${pre.body.id}/apply`, { version: pre.body.version });
    expect(apply.status).toBe(409);
    expect(apply.body.error.code).toBe('IMPORT_HAS_ERRORS');
    // die fehlgeschlagene Übernahme hat nichts verändert, auch nicht die Version des Laufs
    const cur = (await manager.get(`/catalog/imports/${pre.body.id}`)).body;
    expect(cur).toMatchObject({ status: 'PREVIEWED', version: pre.body.version });
    const dis = await manager.post(`/catalog/imports/${pre.body.id}/discard`, { version: cur.version });
    expect(dis.status).toBe(200);
    expect(dis.body.status).toBe('DISCARDED');
  });

  it('[MIG-007] veraltete Vorschau: Katalog nach der Vorschau geändert → IMPORT_STALE, nichts übernommen', async () => {
    const pre = await manager.upload('/catalog/imports?format=csv', csv([['sku', 'kitchen_name'], ['DEMO-FRIES', 'FRITES IMPORT']]));
    const fries = (await manager.get(`/catalog/products/${cat.productIds.FRIES}`)).body;
    await manager.send('patch', `/catalog/products/${fries.id}`, { version: fries.version, kitchenName: 'FRITES BACKOFFICE' });
    const res = await manager.post(`/catalog/imports/${pre.body.id}/apply`, { version: pre.body.version });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IMPORT_STALE');
    expect((await manager.get(`/catalog/products/${fries.id}`)).body.kitchenName).toBe('FRITES BACKOFFICE');
  });

  it('[GEN-008] XLSX-Import; ungültige Datei wird abgelehnt', async () => {
    const xlsx = await writeExportFile('xlsx', ['sku', 'cost_price'], [['DEMO-WATER', '0.35']]);
    const pre = await manager.upload('/catalog/imports?format=xlsx', xlsx);
    expect(pre.status, JSON.stringify(pre.body)).toBe(201);
    expect(pre.body.rows[0]).toMatchObject({ action: 'UPDATE', changes: { cost_price: { to: '0.35' } } });
    const bad = await manager.upload('/catalog/imports?format=xlsx', Buffer.from('kein xlsx'));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ code: 'IMPORT_FILE_INVALID' });
    const exp = await manager.download('/catalog/export?format=xlsx');
    expect(exp.status).toBe(200);
    expect((exp.body as Buffer).readUInt32BE(0)).toBe(0x504b0304);
  });

  it('[PERM-001] Buchhaltung darf weder importieren noch exportieren', async () => {
    expect((await compta.upload('/catalog/imports?format=csv', csv([['sku'], ['X']]))).status).toBe(403);
    expect((await compta.get('/catalog/export?format=csv')).status).toBe(403);
  });
});
