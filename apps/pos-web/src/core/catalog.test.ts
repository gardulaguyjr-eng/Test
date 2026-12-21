import { describe, expect, it } from 'vitest';
import { CatalogView } from './catalog.js';
import { AREA_TERRACE, CAT_DRINKS, CAT_FOOD, COURSE_MAIN, G_COOK, G_EXTRA, O_CHEESE, O_RARE, O_WELL, PL_STD, PL_TAKEAWAY, PL_TERRACE, P_BEER, P_BURGER, P_HH, P_OPEN, P_SOLD_OUT, T1, T_TERRACE, V_LARGE, catalog } from './test-fixtures.js';

const noon = new Date('2026-12-21T11:00:00Z'); // Montag 12:00 in Luxemburg
const table = { tableIds: [T1], serviceType: 'TABLE' as const };

describe('[TST-051] [ARC-011] Katalogsicht der Kasse', () => {
  it('[I18N-001] Anzeigenamen in der Sprache der Oberfläche, Beleg- und Bontexte in der Standardsprache', () => {
    const de = new CatalogView(catalog, 'de');
    expect(de.productName(P_BURGER)).toBe('Demo-Burger');
    expect(new CatalogView(catalog, 'en').productName(P_BEER)).toBe('Demo beer');
    expect(de.courseName(COURSE_MAIN)).toBe('Hauptgang');
    expect(de.variants(P_BEER)).toEqual([{ id: V_LARGE, name: 'Groß' }]);
    const g = de.groups(P_BURGER);
    expect(g.map((x) => x.name)).toEqual(['Garstufe', 'Extras']);
    expect(g[0]!.options[1]).toMatchObject({ id: O_WELL, name: 'Durch', receiptName: 'Bien cuit', kitchenName: 'Bien cuit' });
    expect(de.optionName(O_RARE, 'x')).toBe('Blutig');
    expect(de.optionName('unknown', 'Snapshot')).toBe('Snapshot');
  });

  it('[POS-005] Kategorien sortiert, ohne leere Kategorien, ohne offene Artikel und Menüs (K-31, K-39)', () => {
    const v = new CatalogView(catalog, 'fr');
    expect(v.categories().map((c) => [c.id, c.productIds])).toEqual([
      [CAT_FOOD, [P_SOLD_OUT, P_BURGER]],
      [CAT_DRINKS, [P_BEER, P_HH]],
    ]);
    const plain = new CatalogView({ ...catalog, display: null }, 'fr');
    expect(plain.categories()[0]!.productIds).toContain(P_BURGER);
    expect(plain.productName(P_BURGER)).toBe('Burger Démo');
  });

  it('[CAT-009] [CAT-010] [CAT-012] Preis und Verfügbarkeit wie auf der Bridge', () => {
    const v = new CatalogView(catalog, 'fr');
    expect(v.price(P_BEER, null, table, noon)).toEqual({ priceCents: 450, priceListId: PL_STD });
    expect(v.price(P_BEER, null, { tableIds: [T_TERRACE], serviceType: 'TABLE' }, noon)).toEqual({ priceCents: 500, priceListId: PL_TERRACE });
    expect(v.price(P_BEER, V_LARGE, table, noon)?.priceCents).toBe(650);
    expect(v.price(P_BURGER, null, { tableIds: [], serviceType: 'TAKEAWAY' }, noon)).toEqual({ priceCents: 1700, priceListId: PL_TAKEAWAY });
    expect(v.availability(P_SOLD_OUT, {}, noon)).toEqual({ available: false, reason: 'SOLD_OUT' });
    expect(v.availability(P_SOLD_OUT, { [P_SOLD_OUT]: false }, noon).available).toBe(true);
    expect(v.availability(P_BURGER, { [P_BURGER]: true }, noon).reason).toBe('SOLD_OUT');
    expect(v.availability(P_HH, {}, noon)).toEqual({ available: false, reason: 'OUT_OF_HOURS' });
    expect(v.availability(P_HH, {}, new Date('2026-12-21T18:00:00Z')).available).toBe(true);
    expect(v.availability('unknown', {}, noon).available).toBe(false);
    expect(AREA_TERRACE).toBeTruthy();
  });

  it('[POS-008] [CAT-004] Position mit Snapshot; Pflichtauswahl und Höchstmengen werden geprüft', () => {
    const v = new CatalogView(catalog, 'de');
    const base = { lineId: 'l1', variantId: null, quantity: 2, courseId: null, order: table, soldOut: {}, at: noon };
    expect(v.buildLine({ ...base, productId: P_BURGER, selections: [] })).toMatchObject({ ok: false, code: 'MODIFIER_INVALID' });
    expect(v.buildLine({ ...base, productId: P_BURGER, selections: [{ groupId: G_COOK, optionId: O_RARE }, { groupId: G_EXTRA, optionId: O_CHEESE, quantity: 3 }] })).toMatchObject({ ok: false, code: 'MODIFIER_INVALID' });
    const r = v.buildLine({ ...base, productId: P_BURGER, selections: [{ groupId: G_COOK, optionId: O_RARE }, { groupId: G_EXTRA, optionId: O_CHEESE, quantity: 2 }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.line.product).toMatchObject({ productId: P_BURGER, name: 'Burger Démo', kitchenName: 'BURGER DÉMO', unitPriceCents: 1850, priceListId: PL_STD, openItem: false, manualPrice: false, allergenKeys: ['gluten'] });
    expect(r.line.courseId).toBe(COURSE_MAIN); // Standardgang des Artikels
    expect(r.line.modifiers).toEqual([
      { optionId: O_RARE, groupId: G_COOK, name: 'Saignant', kitchenName: 'SAIGNANT', priceDeltaCents: 0, quantity: 1, allergenKeys: [] },
      { optionId: O_CHEESE, groupId: G_EXTRA, name: 'Fromage', kitchenName: 'FROMAGE', priceDeltaCents: 150, quantity: 2, allergenKeys: [] },
    ]);
    expect(v.buildLine({ ...base, productId: P_SOLD_OUT, selections: [] })).toMatchObject({ ok: false, code: 'PRODUCT_UNAVAILABLE', details: { reason: 'SOLD_OUT' } });
    expect(v.buildLine({ ...base, productId: P_OPEN, selections: [] })).toMatchObject({ ok: false, code: 'OPEN_ITEM' });
    expect(v.buildLine({ ...base, productId: 'nope', selections: [] })).toMatchObject({ ok: false, code: 'UNKNOWN_PRODUCT' });
    expect(v.buildLine({ ...base, productId: P_HH, selections: [], at: new Date('2026-12-21T18:00:00Z'), order: { tableIds: [], serviceType: 'TAKEAWAY' } })).toMatchObject({ ok: true });
    const noPrice = new CatalogView({ ...catalog, priceLists: [] }, 'fr');
    expect(noPrice.buildLine({ ...base, productId: P_BEER, selections: [] })).toMatchObject({ ok: false, code: 'NO_PRICE' });
  });
});
