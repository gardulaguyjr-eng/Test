import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CatalogSeedResult } from '@boho/database';
import { createHarness, type Client, type Harness } from './test/harness.js';

/**
 * Modul 2.2 – Katalog in der Cloud (TST-043). Fachliche Tests der Katalog-API; die automatische
 * Matrix (401/403/400/fremder Mandant 404) deckt matrix.int.test.ts für alle Routen ab.
 */
let h: Harness;
let owner: Client;
let manager: Client;
let compta: Client;
let cat: CatalogSeedResult;
let locationId: string;

const t = (s: string) => ({ fr: `${s} FR`, de: `${s} DE`, en: `${s} EN` });

beforeAll(async () => {
  h = await createHarness('boho_test_api_catalog');
  owner = await h.login('owner@demo-bistro.example.com');
  manager = await h.login('manager@demo-bistro.example.com');
  compta = await h.login('compta@demo-bistro.example.com');
  const A = h.seed.tenants['demo-bistro']!;
  cat = A.catalog!;
  locationId = A.locationId;
}, 120_000);

afterAll(async () => {
  await h?.close();
});

const auditActions = async (resourceType: string, resourceId: string) =>
  (await owner.get(`/history/${resourceType}/${resourceId}`)).body.items.map((e: { action: string }) => e.action);

describe('[TST-043] [TAX-001] [TAX-002] Steuerklassen', () => {
  it('[TAX-001] Seed-Steuerklassen sind konfiguriert, nicht im Code', async () => {
    const res = await owner.get('/tax/classes');
    expect(res.status).toBe(200);
    const food = res.body.items.find((c: { key: string }) => c.key === 'food');
    expect(food.rates.map((r: { saleContext: string }) => r.saleContext).sort()).toEqual(['DINE_IN', 'TAKEAWAY']);
  });

  it('[TAX-002] neue Klasse mit Gültigkeitszeitraum; überlappende Sätze werden abgelehnt', async () => {
    const created = await owner.post('/tax/classes', {
      key: 'test-class', name: t('Test'), rates: [{ saleContext: 'ANY', rateBp: 1000, validFrom: '2026-01-01', validTo: '2026-12-31' }],
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    const overlap = await owner.post(`/tax/classes/${id}/rates`, { saleContext: 'ANY', rateBp: 1100, validFrom: '2026-06-01' });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('TAX_RATE_OVERLAP');
    const next = await owner.post(`/tax/classes/${id}/rates`, { saleContext: 'ANY', rateBp: 1100, validFrom: '2027-01-01' });
    expect(next.status).toBe(201);
    expect(next.body.rates).toHaveLength(2);
    // ein spezifischer Satz (Restaurant) neben ANY ist keine Überschneidung, sondern hat Vorrang (TAX-002)
    const specific = await owner.post(`/tax/classes/${id}/rates`, { saleContext: 'DINE_IN', rateBp: 1200, validFrom: '2026-06-01', validTo: '2026-12-31' });
    expect(specific.status).toBe(201);
    const dup = await owner.post('/tax/classes', { key: 'test-class', name: t('Dup') });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CATALOG_KEY_TAKEN');
  });

  it('[TAX-001] [DB-011] Steuersatz wird archiviert statt geändert; danach ist ein Ersatz möglich', async () => {
    const created = await owner.post('/tax/classes', { key: 'test-archive', name: t('Archiv'), rates: [{ saleContext: 'ANY', rateBp: 500, validFrom: '2026-01-01' }] });
    const rateId = created.body.rates[0].id;
    const archived = await owner.post(`/tax/rates/${rateId}/archive`);
    expect(archived.status).toBe(200);
    expect(archived.body.rates[0].archived).toBe(true);
    const replacement = await owner.post(`/tax/classes/${created.body.id}/rates`, { saleContext: 'ANY', rateBp: 600, validFrom: '2026-01-01' });
    expect(replacement.status).toBe(201);
    expect(await auditActions('tax_class', created.body.id)).toEqual(expect.arrayContaining(['tax_class.created', 'tax_rate.archived', 'tax_rate.created']));
  });

  it('[PERM-001] Manager darf Steuerklassen lesen, aber nicht ändern (settings.edit)', async () => {
    expect((await manager.get('/tax/classes')).status).toBe(200);
    expect((await manager.post('/tax/classes', { key: 'manager-try', name: t('X') })).status).toBe(403);
  });
});

describe('[TST-043] [CAT-001] [POS-009] [CAT-007] Kategorien, Gänge, Kennzeichnungen', () => {
  it('[CAT-001] Unterkategorie; Zyklen werden abgelehnt', async () => {
    const parent = await owner.post('/catalog/categories', { name: t('Eltern') });
    const child = await owner.post('/catalog/categories', { name: t('Kind'), parentId: parent.body.id });
    expect(child.status).toBe(201);
    const cycle = await owner.send('patch', `/catalog/categories/${parent.body.id}`, { version: parent.body.version, parentId: child.body.id });
    expect(cycle.status).toBe(400);
    expect(cycle.body.error.code).toBe('CATALOG_CATEGORY_CYCLE');
  });

  it('[DB-008] veraltete Version führt zu 409, Archivieren ist möglich', async () => {
    const c = await owner.post('/catalog/courses', { name: t('Zwischengang'), sortOrder: 15 });
    const ok = await owner.send('patch', `/catalog/courses/${c.body.id}`, { version: c.body.version, sortOrder: 16 });
    expect(ok.status).toBe(200);
    const stale = await owner.send('patch', `/catalog/courses/${c.body.id}`, { version: c.body.version, sortOrder: 17 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CONFLICT_VERSION');
    const archived = await owner.send('patch', `/catalog/courses/${c.body.id}`, { version: ok.body.version, archived: true });
    expect(archived.body.archived).toBe(true);
  });

  it('[CAT-007] Kennzeichnungen vegan/vegetarisch/scharf sind vorhanden, Schlüssel eindeutig', async () => {
    const labels = await owner.get('/catalog/labels');
    expect(labels.body.items.map((l: { key: string }) => l.key).sort()).toEqual(['spicy', 'vegan', 'vegetarian']);
    const dup = await owner.post('/catalog/labels', { key: 'vegan', name: t('Vegan') });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CATALOG_KEY_TAKEN');
  });

  it('[CAT-007] Allergen-Katalog liefert die 14 EU-Hauptallergene', async () => {
    const meta = await owner.get('/catalog/meta');
    expect(meta.body.allergenKeys).toHaveLength(14);
  });
});

describe('[TST-043] [CAT-004] [CAT-005] Modifiergruppen', () => {
  it('[CAT-004] ungültige Mindest-/Höchstauswahl wird abgelehnt', async () => {
    const bad = await owner.post('/catalog/modifier-groups', { name: t('Falsch'), minSelect: 3, maxSelect: 2, options: [{ name: t('A') }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('CATALOG_MODIFIER_GROUP_INVALID');
  });

  it('[CAT-005] [GEN-006] fehlende Optionen werden archiviert, nicht gelöscht', async () => {
    const g = await owner.post('/catalog/modifier-groups', {
      name: t('Sauce'), minSelect: 0, maxSelect: 2, options: [{ name: t('Pfeffer'), priceDeltaCents: 200 }, { name: t('Béarnaise'), priceDeltaCents: 250, allergenKeys: ['eggs'] }],
    });
    expect(g.status).toBe(201);
    const keep = g.body.options[0];
    const upd = await owner.send('patch', `/catalog/modifier-groups/${g.body.id}`, { version: g.body.version, options: [{ id: keep.id, name: keep.name, priceDeltaCents: 220 }] });
    expect(upd.status).toBe(200);
    const byId = Object.fromEntries(upd.body.options.map((o: { id: string }) => [o.id, o]));
    expect(byId[keep.id].priceDeltaCents).toBe(220);
    expect(byId[g.body.options[1].id].archived).toBe(true);
  });
});

describe('[TST-043] [CAT-002] [CAT-003] [CAT-006] Artikel und Menüs', () => {
  const base = () => ({ categoryId: cat.categoryIds.FOOD!, kitchenName: 'TEST', taxClassId: cat.taxClassIds.FOOD! });

  it('[CAT-002] [CAT-003] Artikel mit Varianten, Allergenen und Kennzeichnungen anlegen und finden', async () => {
    const res = await owner.post('/catalog/products', {
      ...base(), name: t('Salat'), sku: 'T-SALAD', allergenKeys: ['mustard'], labelKeys: ['vegetarian'],
      variants: [{ name: t('Klein'), sku: 'T-SALAD-S' }, { name: t('Groß'), sku: 'T-SALAD-L' }], modifierGroupIds: [cat.modifierGroupIds.EXTRAS!],
    });
    expect(res.status).toBe(201);
    expect(res.body.variants).toHaveLength(2);
    expect(res.body.missingTranslations).toEqual([]);
    const found = await owner.get('/catalog/products?q=t-salad');
    expect(found.body.items.map((p: { id: string }) => p.id)).toContain(res.body.id);
  });

  it('[VOU-002] Gutscheinartikel: einfach oder offen, ohne Varianten und Optionen; Kennzeichen geht in die Stammdaten', async () => {
    const fixed = await owner.post('/catalog/products', { ...base(), name: t('Gutschein 50'), sku: 'T-GIFT-50', voucher: true });
    expect(fixed.status).toBe(201);
    expect(fixed.body.voucher).toBe(true);
    const open = await owner.post('/catalog/products', { ...base(), name: t('Gutschein frei'), sku: 'T-GIFT-OPEN', type: 'OPEN_ITEM', voucher: true });
    expect(open.status).toBe(201);
    const variants = await owner.post('/catalog/products', { ...base(), name: t('G V'), sku: 'T-GIFT-V', voucher: true, variants: [{ name: t('A'), sku: 'T-GIFT-VA' }] });
    expect(variants.body.error.code).toBe('CATALOG_VOUCHER_INVALID');
    const mods = await owner.post('/catalog/products', { ...base(), name: t('G M'), sku: 'T-GIFT-M', voucher: true, modifierGroupIds: [cat.modifierGroupIds.EXTRAS!] });
    expect(mods.body.error.code).toBe('CATALOG_VOUCHER_INVALID');
    const plain = await owner.post('/catalog/products', { ...base(), name: t('Kein Gutschein'), sku: 'T-NOGIFT' });
    expect(plain.body.voucher).toBe(false);
  });

  it('[CAT-003] SKU ist über Artikel und Varianten eindeutig; Barcode eindeutig', async () => {
    const skuClash = await owner.post('/catalog/products', { ...base(), name: t('X'), sku: 'DEMO-BEER-50' });
    expect(skuClash.status).toBe(409);
    expect(skuClash.body.error.code).toBe('CATALOG_SKU_TAKEN');
    const a = await owner.post('/catalog/products', { ...base(), name: t('B1'), sku: 'T-BC-1', barcode: '4006381333931' });
    expect(a.status).toBe(201);
    const b = await owner.post('/catalog/products', { ...base(), name: t('B2'), sku: 'T-BC-2', barcode: '4006381333931' });
    expect(b.status).toBe(409);
    expect(b.body.error.code).toBe('CATALOG_BARCODE_TAKEN');
  });

  it('[I18N-005] fehlende Übersetzung in der Beschreibung wird gemeldet', async () => {
    const res = await owner.post('/catalog/products', { ...base(), name: t('Beschr'), sku: 'T-DESC', description: { fr: 'Texte', de: 'Text' } });
    expect(res.body.missingTranslations).toEqual(['description.en']);
  });

  it('[CAT-002] Verweis auf archivierte oder unbekannte Stammdaten wird abgelehnt', async () => {
    const res = await owner.post('/catalog/products', { ...base(), name: t('Ref'), sku: 'T-REF', categoryId: '0190a0a0-0000-7000-8000-00000000abcd' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CATALOG_REFERENCE_INVALID');
  });

  it('[CAT-006] Menü: gültig angelegt; verschachtelte Menüs und Typwechsel werden abgelehnt', async () => {
    const menu = await owner.post('/catalog/products', {
      ...base(), type: 'MENU', name: t('Abendmenü'), sku: 'T-MENU',
      menu: { priceRule: { kind: 'SUM_OF_COMPONENTS', adjustmentCents: -200 }, slots: [{ name: t('Haupt'), minSelect: 1, maxSelect: 1, options: [{ productId: cat.productIds.BURGER! }, { productId: cat.productIds.CURRY!, surchargeCents: 100 }] }] },
    });
    expect(menu.status).toBe(201);
    expect(menu.body.menu.slots[0].options).toHaveLength(2);
    const nested = await owner.post('/catalog/products', {
      ...base(), type: 'MENU', name: t('Verschachtelt'), sku: 'T-MENU-2',
      menu: { priceRule: { kind: 'FIXED', priceCents: 3000 }, slots: [{ name: t('Menü'), minSelect: 1, maxSelect: 1, options: [{ productId: cat.productIds.MENU! }] }] },
    });
    expect(nested.status).toBe(400);
    expect(nested.body.error.code).toBe('CATALOG_MENU_INVALID');
    const simpleWithMenu = await owner.post('/catalog/products', {
      ...base(), name: t('Kein Menü'), sku: 'T-NOMENU',
      menu: { priceRule: { kind: 'FIXED', priceCents: 3000 }, slots: [{ name: t('S'), minSelect: 1, maxSelect: 1, options: [{ productId: cat.productIds.SOUP! }] }] },
    });
    expect(simpleWithMenu.status).toBe(400);
    const typeChange = await owner.send('patch', `/catalog/products/${menu.body.id}`, { version: menu.body.version, type: 'SIMPLE' });
    expect(typeChange.status).toBe(400);
  });

  it('[GEN-006] [GEN-007] Archivieren statt Löschen; Änderungsverlauf mit vorher/nachher', async () => {
    const p = await owner.post('/catalog/products', { ...base(), name: t('Alt'), sku: 'T-OLD' });
    const renamed = await owner.send('patch', `/catalog/products/${p.body.id}`, { version: p.body.version, kitchenName: 'NEU' });
    const archived = await owner.send('patch', `/catalog/products/${p.body.id}`, { version: renamed.body.version, archived: true });
    expect(archived.body.archived).toBe(true);
    const list = await owner.get('/catalog/products?q=T-OLD');
    expect(list.body.items).toHaveLength(0);
    const withArchived = await owner.get('/catalog/products?q=T-OLD&includeArchived=true');
    expect(withArchived.body.items).toHaveLength(1);
    const history = await owner.get(`/history/product/${p.body.id}`);
    const update = history.body.items.find((e: { action: string; after: { version: number } }) => e.action === 'product.updated' && e.after.version === renamed.body.version);
    expect(update.before.kitchenName).toBe('TEST');
    expect(update.after.kitchenName).toBe('NEU');
    expect(update.actorUserId).not.toBeNull();
  });
});

describe('[TST-043] [CAT-009] [CAT-010] [CAT-011] [CAT-012] Preise, Zeitfenster, Ausverkauft', () => {
  // Mittwoch, 3. März 2027 (Europe/Luxembourg, UTC+1)
  const WED_LUNCH = '2027-03-03T12:00:00.000Z'; // 13:00 lokal
  const WED_HAPPY = '2027-03-03T16:30:00.000Z'; // 17:30 lokal
  const SAT_LUNCH = '2027-03-06T12:00:00.000Z';
  const preview = (q: Record<string, string>) => owner.get(`/catalog/price-preview?${new URLSearchParams({ locationId, ...q })}`);

  it('[CAT-009] Standardpreis, Take-away-Preis und Variantenpreis', async () => {
    const std = await preview({ productId: cat.productIds.BURGER!, at: WED_LUNCH });
    expect(std.body).toMatchObject({ priceCents: 1850, priceListId: cat.priceListIds.STANDARD, taxRateBp: 900, available: true, businessDate: '2027-03-03' });
    const ta = await preview({ productId: cat.productIds.BURGER!, saleContext: 'TAKEAWAY', at: WED_LUNCH });
    expect(ta.body).toMatchObject({ priceCents: 1650, priceListId: cat.priceListIds.TAKEAWAY, taxRateBp: 450 });
    const beer = await owner.get(`/catalog/products/${cat.productIds.BEER}`);
    const xl = await preview({ productId: cat.productIds.BEER!, variantId: beer.body.variants[0].id, at: WED_LUNCH });
    expect(xl.body.priceCents).toBe(650);
  });

  it('[CAT-010] Happy Hour gilt nur im Zeitfenster', async () => {
    expect((await preview({ productId: cat.productIds.BEER!, at: WED_HAPPY })).body).toMatchObject({ priceCents: 300, priceListId: cat.priceListIds.HAPPY_HOUR, taxRateBp: 1950 });
    expect((await preview({ productId: cat.productIds.BEER!, at: WED_LUNCH })).body.priceCents).toBe(400);
  });

  it('[CAT-011] Menü nur werktags mittags verfügbar', async () => {
    expect((await preview({ productId: cat.productIds.MENU!, at: WED_LUNCH })).body.available).toBe(true);
    const sat = await preview({ productId: cat.productIds.MENU!, at: SAT_LUNCH });
    expect(sat.body).toMatchObject({ available: false, unavailableReason: 'OUT_OF_HOURS' });
  });

  it('[CAT-009] [CAT-015] [AUD-004] Preise ersetzen: auditiert mit hinzugefügt/geändert/entfernt; Duplikate abgelehnt', async () => {
    const list = await owner.post('/catalog/price-lists', { name: 'Test-Liste', priority: -10 });
    expect(list.status).toBe(201);
    const v1 = await owner.send('put', `/catalog/price-lists/${list.body.id}/items`, {
      version: list.body.version, items: [{ productId: cat.productIds.SOUP!, priceCents: 700 }, { productId: cat.productIds.FRIES!, priceCents: 400 }],
    });
    expect(v1.status).toBe(200);
    expect(v1.body.items).toHaveLength(2);
    const v2 = await owner.send('put', `/catalog/price-lists/${list.body.id}/items`, {
      version: v1.body.version, items: [{ productId: cat.productIds.SOUP!, priceCents: 720 }, { productId: cat.productIds.WATER!, priceCents: 300 }],
    });
    expect(v2.status).toBe(200);
    const history = await owner.get(`/history/price_list/${list.body.id}`);
    const change = history.body.items.find((e: { action: string }) => e.action === 'price.changed');
    expect(change.after.added).toHaveLength(1);
    expect(change.after.changed).toEqual([expect.objectContaining({ productId: cat.productIds.SOUP, previousPriceCents: 700, priceCents: 720 })]);
    expect(change.after.removed).toHaveLength(1);
    const stale = await owner.send('put', `/catalog/price-lists/${list.body.id}/items`, { version: v1.body.version, items: [] });
    expect(stale.status).toBe(409);
    const dup = await owner.send('put', `/catalog/price-lists/${list.body.id}/items`, {
      version: v2.body.version, items: [{ productId: cat.productIds.SOUP!, priceCents: 1 }, { productId: cat.productIds.SOUP!, priceCents: 2 }],
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.code).toBe('PRICE_LIST_DUPLICATE_ITEM');
  });

  it('[PERM-001] Buchhaltung darf Preise weder sehen noch ändern', async () => {
    expect((await compta.get('/catalog/price-lists')).status).toBe(403);
  });

  it('[CAT-012] [AUD-004] ausverkauft und wieder verfügbar, mit Audit', async () => {
    const off = await manager.send('put', `/catalog/products/${cat.productIds.CURRY}/sold-out`, { locationId, soldOut: true });
    expect(off.status).toBe(200);
    expect(off.body.soldOut).toBe(true);
    expect((await preview({ productId: cat.productIds.CURRY!, at: WED_LUNCH })).body).toMatchObject({ available: false, unavailableReason: 'SOLD_OUT' });
    const on = await manager.send('put', `/catalog/products/${cat.productIds.CURRY}/sold-out`, { locationId, soldOut: false });
    expect(on.body.soldOut).toBe(false);
    expect(await auditActions('product', cat.productIds.CURRY!)).toEqual(expect.arrayContaining(['product.sold_out', 'product.back_in_stock']));
  });
});

describe('[TST-043] [CAT-016] POS-Tastenlayouts', () => {
  it('[CAT-016] Layout anlegen; doppelte Zelle und unbekannter Artikel werden abgelehnt', async () => {
    const tile = (row: number, col: number, refId = cat.productIds.SOUP!) => ({ kind: 'PRODUCT', refId, row, col });
    const ok = await owner.post('/catalog/pos-layouts', { name: 'Bar', locationId, pages: [{ name: t('Bar'), tiles: [tile(0, 0), tile(0, 1, cat.productIds.BEER!)] }] });
    expect(ok.status).toBe(201);
    const dupCell = await owner.post('/catalog/pos-layouts', { name: 'Dup', pages: [{ name: t('P'), tiles: [tile(0, 0), tile(0, 0, cat.productIds.BEER!)] }] });
    expect(dupCell.status).toBe(400);
    const unknown = await owner.post('/catalog/pos-layouts', { name: 'Unk', pages: [{ name: t('P'), tiles: [tile(1, 1, '0190a0a0-0000-7000-8000-00000000beef')] }] });
    expect(unknown.status).toBe(400);
  });
});

describe('[TST-053] [NFR-004] Artikelsuche', () => {
  it('[NFR-004] Suche nach Name oder SKU in 300 zusätzlichen Artikeln: p95 unter 500 ms', async () => {
    const base = { categoryId: cat.categoryIds.FOOD!, kitchenName: 'PERF', taxClassId: cat.taxClassIds.FOOD! };
    for (let i = 0; i < 300; i++) {
      const r = await owner.post('/catalog/products', { ...base, name: t(`Perf Artikel ${i}`), sku: `PERF-${String(i).padStart(4, '0')}` });
      expect(r.status).toBe(201);
    }
    const terms = ['perf', 'artikel 1', 'PERF-0042', 'burger', 'zzz-nicht-vorhanden'];
    const ms: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const r = await owner.get(`/catalog/products?q=${encodeURIComponent(terms[i % terms.length]!)}`);
      ms.push(performance.now() - t0);
      expect(r.status).toBe(200);
    }
    expect((await owner.get('/catalog/products?q=PERF-0042')).body.items).toHaveLength(1);
    const p95 = [...ms].sort((a, b) => a - b)[Math.ceil(ms.length * 0.95) - 1]!;
    console.warn(`[NFR-004] Artikelsuche p95 ${p95.toFixed(1)} ms (n=${ms.length}, ${300} zusätzliche Artikel)`);
    expect(p95).toBeLessThan(500);
  });
});
