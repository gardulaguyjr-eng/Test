import { describe, expect, it } from 'vitest';
import { parseImportFile, writeExportFile, BASE_COLUMNS, type ParsedFile } from './format.js';
import { parseMoney, planImport, toCells, type ProductLike, type Refs } from './plan.js';

/** Fiktive Stammdaten für die Planungstests (TST-045). */
const refs = (): Refs => ({
  categories: new Map([
    ['a0000000-0000-4000-8000-000000000001', { name: 'Plats', parentId: null, archived: false }],
    ['a0000000-0000-4000-8000-000000000002', { name: 'Burgers', parentId: 'a0000000-0000-4000-8000-000000000001', archived: false }],
    ['a0000000-0000-4000-8000-000000000003', { name: 'Ancien', parentId: null, archived: true }],
  ]),
  taxClasses: [{ id: '11111111-1111-4111-8111-111111111111', key: 'food', archived: false }, { id: '22222222-2222-4222-8222-222222222222', key: 'old', archived: true }],
  courses: [{ id: '33333333-3333-4333-8333-333333333333', nameFr: 'Plat', archived: false }],
  stations: [{ id: '44444444-4444-4444-8444-444444444444', key: 'kitchen', archived: false }],
  labelKeys: new Set(['vegan', 'vegetarian']),
  priceLists: [{ id: 'l-std', name: 'Standard', version: 1 }, { id: 'l-ta', name: 'Take-away', version: 1 }],
  prices: new Map([['l-std', new Map([['p-1', 1450]])], ['l-ta', new Map()]]),
});
const CAT_BURGER = '55555555-5555-4555-8555-555555555555';
const burger = (): ProductLike => ({
  id: 'p-1', type: 'SIMPLE', categoryId: 'a0000000-0000-4000-8000-000000000002', name: { fr: 'Burger', de: 'Burger', en: 'Burger' }, kitchenName: 'BURGER', sku: 'B-1', barcode: null,
  taxClassId: '11111111-1111-4111-8111-111111111111', defaultCourseId: null, productionStationId: '44444444-4444-4444-8444-444444444444',
  allergenKeys: ['gluten', 'milk'], labelKeys: [], costPriceCents: 420, active: true, archived: false, version: 3,
});
const file = (rows: Record<string, string>[], header?: string[]): ParsedFile => ({
  header: header ?? [...BASE_COLUMNS, 'price:Standard', 'price:Take-away'],
  rows: rows.map((cells, i) => ({ rowNumber: i + 2, cells })),
  fileErrors: [],
});
const none = { barcodeOwner: new Map<string, string>(), variantSkus: new Set<string>() };
const plan = (rows: Record<string, string>[], opts: { existing?: ProductLike[]; canEditPrices?: boolean; header?: string[]; conflicts?: typeof none; refs?: Refs } = {}) =>
  planImport(file(rows, opts.header), opts.refs ?? refs(), new Map((opts.existing ?? []).map((p) => [p.sku, p])), opts.conflicts ?? none, { canEditPrices: opts.canEditPrices ?? true });

const newRow = { sku: 'N-1', category: 'Plats > Burgers', name_fr: 'Veggie', name_de: 'Veggie', name_en: 'Veggie', kitchen_name: 'VEGGIE', tax_class: 'food', 'price:Standard': '13,50' };

describe('[TST-045] [GEN-008] [MIG-001] Importplanung', () => {
  it('[GEN-008] neue Zeile: CREATE mit Standardwerten, Preis in Cent ohne Fließkomma', () => {
    const p = plan([newRow]);
    expect(p.rows[0]).toMatchObject({ action: 'CREATE', errors: [], prices: [{ listId: 'l-std', cents: 1350 }] });
    expect(p.rows[0]!.product!.fields).toMatchObject({ type: 'SIMPLE', categoryId: 'a0000000-0000-4000-8000-000000000002', active: true, sku: 'N-1' });
    expect(p.priceTotals).toEqual({ Standard: { count: 1, sumCents: 1350 } });
  });

  it('[GEN-008] unbekannter Kategoriepfad wird als neue Kategorie geplant (auch unter archivierten nicht)', () => {
    const p = plan([{ ...newRow, category: 'Plats > Salades' }, { ...newRow, sku: 'N-2', category: 'Ancien' }]);
    expect(p.rows.map((r) => r.newCategoryPath)).toEqual(['Plats > Salades', 'Ancien']);
    expect(p.newCategories).toEqual(['Ancien', 'Plats > Salades']);
  });

  it('[MIG-008] Export-Zeile eines bestehenden Artikels ergibt UNCHANGED (idempotent)', () => {
    const r = refs();
    const p = plan([toCells(r, burger())], { existing: [burger()], refs: r });
    expect(p.rows[0]).toMatchObject({ action: 'UNCHANGED', errors: [], prices: [], product: null });
  });

  it('[GEN-008] leere Zelle bleibt unverändert; Änderungen werden Feld für Feld ausgewiesen', () => {
    const p = plan([{ sku: 'B-1', name_de: 'Burger Haus', 'price:Standard': '15.00' }], { existing: [burger()] });
    expect(p.rows[0]!.action).toBe('UPDATE');
    expect(p.rows[0]!.changes).toEqual({ name_de: { from: 'Burger', to: 'Burger Haus' }, 'price:Standard': { from: '14.50', to: '15.00' } });
    expect(p.rows[0]!.product).toEqual({ productId: 'p-1', version: 3, fields: { name: { fr: 'Burger', de: 'Burger Haus', en: 'Burger' } } });
    expect(p.rows[0]!.prices).toEqual([{ listId: 'l-std', cents: 1500 }]);
  });

  it('[GEN-008] „-“ leert optionale Felder und entfernt Preise; Pflichtfelder lassen sich nicht leeren', () => {
    const p = plan([{ sku: 'B-1', cost_price: '-', station: '-', 'price:Standard': '-' }], { existing: [burger()] });
    expect(p.rows[0]!.product!.fields).toEqual({ productionStationId: null, costPriceCents: null });
    expect(p.rows[0]!.prices).toEqual([{ listId: 'l-std', cents: null }]);
    const bad = plan([{ sku: 'B-1', name_fr: '-' }], { existing: [burger()] });
    expect(bad.rows[0]).toMatchObject({ action: 'ERROR', errors: [{ column: 'name_fr', code: 'not_clearable' }] });
  });

  it('[GEN-008] Fehlerprotokoll: Pflichtfelder, unbekannte Verweise, ungültige Werte, je Spalte', () => {
    const p = plan([
      { sku: 'E-1' },
      { ...newRow, sku: 'E-2', tax_class: 'old', labels: 'vegan,unbekannt', allergens: 'gluten,nuts?', 'price:Standard': '12.345', active: 'vielleicht' },
    ]);
    expect(p.rows[0]!.errors.map((e) => e.column).sort()).toEqual(['category', 'kitchen_name', 'name_de', 'name_en', 'name_fr', 'tax_class'].sort());
    expect(p.rows[1]!.errors).toEqual(
      expect.arrayContaining([
        { column: 'tax_class', code: 'unknown' }, { column: 'labels', code: 'unknown' }, { column: 'allergens', code: 'allergen_unknown' },
        { column: 'price:Standard', code: 'money_invalid' }, { column: 'active', code: 'boolean_invalid' },
      ]),
    );
    expect(p.rows.every((r) => r.action === 'ERROR' && r.product === null && r.prices.length === 0)).toBe(true);
  });

  it('[MIG-008] doppelte SKU in der Datei, archivierter Artikel, Menü, SKU einer Variante, fremder Barcode', () => {
    const archived = { ...burger(), sku: 'A-1', archived: true };
    const menu = { ...burger(), sku: 'M-1', type: 'MENU' };
    const p = plan(
      [newRow, { ...newRow }, { sku: 'A-1' }, { sku: 'M-1' }, { ...newRow, sku: 'V-1' }, { ...newRow, sku: 'N-9', barcode: '40000001' }, { ...newRow, sku: 'N-8', type: 'MENU' }],
      { existing: [archived, menu], conflicts: { barcodeOwner: new Map([['40000001', 'OTHER']]), variantSkus: new Set(['V-1']) } },
    );
    expect(p.rows.map((r) => r.errors[0]?.code ?? r.action)).toEqual(['CREATE', 'duplicate_in_file', 'archived', 'menu_not_supported', 'sku_taken', 'barcode_taken', 'menu_not_supported']);
  });

  it('[PERM-001] Preisänderung ohne price.edit wird als Fehler gemeldet; unveränderte Preise sind erlaubt', () => {
    const r = refs();
    const ok = plan([{ ...toCells(r, burger()), name_en: 'Beef burger' }], { existing: [burger()], canEditPrices: false, refs: r });
    expect(ok.rows[0]!.action).toBe('UPDATE');
    const denied = plan([{ sku: 'B-1', 'price:Standard': '16' }], { existing: [burger()], canEditPrices: false });
    expect(denied.rows[0]!.errors).toEqual([{ column: 'price:Standard', code: 'price_permission' }]);
  });

  it('[GEN-008] Typwechsel eines bestehenden Artikels wird abgelehnt', () => {
    expect(plan([{ sku: 'B-1', type: 'OPEN_ITEM' }], { existing: [burger()] }).rows[0]!.errors).toEqual([{ column: 'type', code: 'type_change' }]);
  });

  it('[MIG-007] unbekannte Preisliste ist ein Dateifehler; Prüfsumme ist stabil und ändert sich mit dem Bestand', () => {
    const header = [...BASE_COLUMNS, 'price:Terrasse X'];
    expect(plan([newRow], { header }).fileErrors).toEqual([{ column: 'price:Terrasse X', code: 'price_list_unknown' }]);
    const a = plan([{ sku: 'B-1', name_de: 'X' }], { existing: [burger()] });
    const b = plan([{ sku: 'B-1', name_de: 'X' }], { existing: [burger()] });
    const c = plan([{ sku: 'B-1', name_de: 'X' }], { existing: [{ ...burger(), version: 4 }] });
    expect(a.hash).toBe(b.hash);
    expect(c.hash).not.toBe(a.hash);
  });

  it('[GEN-008] Geldbeträge: Komma oder Punkt, höchstens zwei Nachkommastellen, nie negativ', () => {
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('12.05')).toBe(1205);
    expect(parseMoney('1 234,50')).toBe(123450);
    expect(parseMoney('7')).toBe(700);
    expect(parseMoney('9,99 €'.replace(' ', ''))).toBe(999);
    for (const bad of ['12.345', '-1', 'abc', '1e3', '', '12,']) expect(parseMoney(bad), bad).toBeNull();
  });
  void CAT_BURGER;
});

describe('[TST-045] [GEN-008] [CAT-019] Dateiformat CSV und XLSX', () => {
  it('[GEN-008] CSV mit Semikolon und BOM, Anführungszeichen und Umlauten', async () => {
    const csv = '\ufeffsku;name_fr;name_de\r\nA-1;"Soupe; du jour";Tagessuppe für Gäste\r\n;;\r\n';
    const f = await parseImportFile('csv', Buffer.from(csv));
    expect(f.fileErrors).toEqual([]);
    expect(f.rows).toEqual([{ rowNumber: 2, cells: { sku: 'A-1', name_fr: 'Soupe; du jour', name_de: 'Tagessuppe für Gäste' } }]);
  });

  it('[GEN-008] CSV mit Komma; unbekannte, doppelte und fehlende Spalten sind Dateifehler', async () => {
    const f = await parseImportFile('csv', Buffer.from('SKU,Foo,name_fr,name_fr,Price: Standard\nA,b,c,d,1\n'));
    expect(f.header).toEqual(['sku', 'foo', 'name_fr', 'name_fr', 'price:Standard']);
    expect(f.fileErrors).toEqual([{ column: 'Foo', code: 'column_unknown' }, { column: 'name_fr', code: 'column_duplicate' }]);
    const noSku = await parseImportFile('csv', Buffer.from('name_fr\nx\n'));
    expect(noSku.fileErrors).toEqual([{ column: 'sku', code: 'column_missing' }]);
  });

  it('[SEC-011] kein UTF-8, leere Datei, falsches XLSX und zu viele Zeilen werden abgelehnt', async () => {
    await expect(parseImportFile('csv', Buffer.from([0x73, 0x6b, 0x75, 0x0a, 0xff, 0xfe]))).rejects.toThrow('not_utf8');
    await expect(parseImportFile('csv', Buffer.from(''))).rejects.toThrow('empty');
    await expect(parseImportFile('xlsx', Buffer.from('sku\nA\n'))).rejects.toThrow('not_xlsx');
    await expect(parseImportFile('csv', Buffer.from('sku\n' + 'A\n'.repeat(5001)))).rejects.toThrow('too_many_rows');
  });

  it('[CAT-019] Export und Import sind verlustfrei (CSV und XLSX), Formeln werden entschärft', async () => {
    const header = ['sku', 'name_fr', 'barcode', 'price:Standard'];
    const rows = [['A-1', '=HYPERLINK("x")', '04000001', '12.50'], ['A-2', 'Café crème', '', '']];
    for (const format of ['csv', 'xlsx'] as const) {
      const buf = await writeExportFile(format, header, rows);
      if (format === 'csv') expect(buf.toString('utf8')).toContain(`'=HYPERLINK`);
      const back = await parseImportFile(format, buf);
      expect(back.rows.map((r) => header.map((h) => r.cells[h]))).toEqual(rows);
    }
  });
});
