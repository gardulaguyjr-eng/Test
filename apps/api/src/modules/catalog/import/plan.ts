import { createHash } from 'node:crypto';
import type { Tx } from '@boho/database';
import { ALLERGEN_KEYS } from '@boho/domain';
import { createProductRequestSchema } from '@boho/validation';
import { BASE_COLUMNS, CLEAR, PRICE_PREFIX, type BaseColumn, type ParsedFile } from './format.js';

/**
 * Plant einen Artikel-Import gegen den aktuellen Katalog (GEN-008, MIG-001, MIG-007, MIG-008).
 * Grundregeln: leere Zelle = unverändert (bei Neuanlage: Standardwert), „-“ = Feld bzw. Preis
 * entfernen. Schlüssel ist die SKU; derselbe Import zweimal ergibt beim zweiten Mal nur
 * „unverändert“ (idempotent). Artikel, die in der Datei fehlen, bleiben unberührt (nie löschen).
 */

export interface ProductLike {
  id: string; type: string; categoryId: string; name: { fr: string; de: string; en: string }; kitchenName: string; sku: string; barcode: string | null;
  taxClassId: string; defaultCourseId: string | null; productionStationId: string | null; allergenKeys: string[]; labelKeys: string[];
  costPriceCents: number | null; active: boolean; archived: boolean; version: number;
}

export interface Refs {
  categories: Map<string, { name: string; parentId: string | null; archived: boolean }>;
  taxClasses: { id: string; key: string; archived: boolean }[];
  courses: { id: string; nameFr: string; archived: boolean }[];
  stations: { id: string; key: string; archived: boolean }[];
  labelKeys: Set<string>;
  priceLists: { id: string; name: string; version: number }[];
  /** Grundpreis je Liste und Artikel (ohne Varianten) */
  prices: Map<string, Map<string, number>>;
}

export async function loadRefs(tx: Tx): Promise<Refs> {
  const [cats, taxes, courses, stations, labels, lists] = await Promise.all([
    tx.category.findMany({ select: { id: true, name: true, parentId: true, archivedAt: true } }),
    tx.taxClass.findMany({ select: { id: true, key: true, archivedAt: true } }),
    tx.course.findMany({ select: { id: true, name: true, archivedAt: true } }),
    tx.productionStation.findMany({ select: { id: true, key: true, archivedAt: true } }),
    tx.productLabel.findMany({ where: { archivedAt: null }, select: { key: true } }),
    tx.priceList.findMany({ where: { archivedAt: null }, select: { id: true, name: true, version: true, items: { where: { variantId: null }, select: { productId: true, priceCents: true } } }, orderBy: [{ priority: 'asc' }, { name: 'asc' }] }),
  ]);
  const fr = (n: unknown) => ((n as { fr?: string } | null)?.fr ?? '').trim();
  return {
    categories: new Map(cats.map((c) => [c.id, { name: fr(c.name), parentId: c.parentId, archived: c.archivedAt !== null }])),
    taxClasses: taxes.map((t) => ({ id: t.id, key: t.key, archived: t.archivedAt !== null })),
    courses: courses.map((c) => ({ id: c.id, nameFr: fr(c.name), archived: c.archivedAt !== null })),
    stations: stations.map((s) => ({ id: s.id, key: s.key, archived: s.archivedAt !== null })),
    labelKeys: new Set(labels.map((l) => l.key)),
    priceLists: lists.map((l) => ({ id: l.id, name: l.name, version: l.version })),
    prices: new Map(lists.map((l) => [l.id, new Map(l.items.map((i) => [i.productId, i.priceCents]))])),
  };
}

// --- Darstellung (gemeinsam für Export und Vergleich) ----------------------------------------------
export const formatCents = (c: number) => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}`;
const SEP = ' > ';

export function categoryPath(refs: Refs, id: string): string {
  const parts: string[] = [];
  let cur: string | null = id;
  for (let i = 0; cur && i < 20; i++) {
    const c = refs.categories.get(cur);
    if (!c) break;
    parts.unshift(c.name);
    cur = c.parentId;
  }
  return parts.join(SEP);
}

export const priceColumns = (refs: Refs) => refs.priceLists.map((l) => PRICE_PREFIX + l.name);

/** Ein Artikel als Zeile im Austauschformat. */
export function toCells(refs: Refs, p: ProductLike): Record<string, string> {
  const cells: Record<string, string> = {
    sku: p.sku,
    type: p.type,
    category: categoryPath(refs, p.categoryId),
    name_fr: p.name.fr,
    name_de: p.name.de,
    name_en: p.name.en,
    kitchen_name: p.kitchenName,
    tax_class: refs.taxClasses.find((t) => t.id === p.taxClassId)?.key ?? '',
    course: p.defaultCourseId ? (refs.courses.find((c) => c.id === p.defaultCourseId)?.nameFr ?? '') : '',
    station: p.productionStationId ? (refs.stations.find((s) => s.id === p.productionStationId)?.key ?? '') : '',
    allergens: [...p.allergenKeys].sort().join(','),
    labels: [...p.labelKeys].sort().join(','),
    cost_price: p.costPriceCents === null ? '' : formatCents(p.costPriceCents),
    barcode: p.barcode ?? '',
    active: p.active ? '1' : '0',
  };
  for (const l of refs.priceLists) {
    const c = refs.prices.get(l.id)?.get(p.id);
    cells[PRICE_PREFIX + l.name] = c === undefined ? '' : formatCents(c);
  }
  return cells;
}

// --- Normalisierung einzelner Zellen -------------------------------------------------------------
type Norm = { value: string } | { error: string };
const MONEY = /^(\d{1,7})(?:[.,](\d{1,2}))?$/;
export function parseMoney(v: string): number | null {
  const m = MONEY.exec(v.replace(/\s/g, '').replace(/€$/, ''));
  if (!m) return null;
  return Number.parseInt(m[1]!, 10) * 100 + Number.parseInt((m[2] ?? '0').padEnd(2, '0'), 10);
}
const list = (v: string) => [...new Set(v.split(/[,;|]/).map((x) => x.trim().toLowerCase()).filter(Boolean))].sort();
const TRUE = new Set(['1', 'true', 'yes', 'oui', 'ja', 'x']);
const FALSE = new Set(['0', 'false', 'no', 'non', 'nein']);

function normalize(col: string, raw: string): Norm {
  if (col.startsWith(PRICE_PREFIX)) {
    const c = parseMoney(raw);
    return c === null ? { error: 'money_invalid' } : { value: formatCents(c) };
  }
  switch (col as BaseColumn) {
    case 'type':
      return raw.toUpperCase() === 'SIMPLE' || raw.toUpperCase() === 'OPEN_ITEM' ? { value: raw.toUpperCase() } : { error: raw.toUpperCase() === 'MENU' ? 'menu_not_supported' : 'type_invalid' };
    case 'category':
      return { value: raw.split('>').map((s) => s.trim()).filter(Boolean).join(SEP) };
    case 'allergens': {
      const l = list(raw);
      return l.every((k) => (ALLERGEN_KEYS as readonly string[]).includes(k)) ? { value: l.join(',') } : { error: 'allergen_unknown' };
    }
    case 'labels':
      return { value: list(raw).join(',') };
    case 'tax_class':
    case 'station':
      return { value: raw.toLowerCase() };
    case 'cost_price': {
      const c = parseMoney(raw);
      return c === null ? { error: 'money_invalid' } : { value: formatCents(c) };
    }
    case 'active': {
      const v = raw.toLowerCase();
      return TRUE.has(v) ? { value: '1' } : FALSE.has(v) ? { value: '0' } : { error: 'boolean_invalid' };
    }
    default:
      return { value: raw };
  }
}

/** Spalten, die mit „-“ geleert werden dürfen (optionale Felder). */
const CLEARABLE = new Set<string>(['course', 'station', 'allergens', 'labels', 'cost_price', 'barcode']);

// --- Plan ------------------------------------------------------------------------------------------
export interface PlannedRow {
  rowNumber: number;
  key: string | null;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
  errors: { column: string | null; code: string }[];
  changes: Record<string, { from: string; to: string }> | null;
  /** Kategorie, die neu angelegt werden muss (Pfad), falls die Zeile darauf verweist */
  newCategoryPath: string | null;
  product: { productId: string | null; version: number | null; fields: Record<string, unknown> } | null;
  prices: { listId: string; cents: number | null }[];
}

export interface ImportPlan {
  rows: PlannedRow[];
  newCategories: string[];
  fileErrors: { column: string | null; code: string }[];
  priceTotals: Record<string, { count: number; sumCents: number }>;
  hash: string;
}

const FIELD_OF: Record<BaseColumn, string | null> = {
  sku: 'sku', type: null, category: 'categoryId', name_fr: 'name', name_de: 'name', name_en: 'name', kitchen_name: 'kitchenName', tax_class: 'taxClassId',
  course: 'defaultCourseId', station: 'productionStationId', allergens: 'allergenKeys', labels: 'labelKeys', cost_price: 'costPriceCents', barcode: 'barcode', active: 'active',
};
const COLUMN_OF_FIELD: Record<string, string> = { categoryId: 'category', kitchenName: 'kitchen_name', taxClassId: 'tax_class', defaultCourseId: 'course', productionStationId: 'station', allergenKeys: 'allergens', labelKeys: 'labels', costPriceCents: 'cost_price' };
export const NEW_CATEGORY = '00000000-0000-4000-8000-000000000000';

export function planImport(
  file: ParsedFile,
  refs: Refs,
  existing: Map<string, ProductLike>,
  conflicts: { barcodeOwner: Map<string, string>; variantSkus: Set<string> },
  opts: { canEditPrices: boolean },
): ImportPlan {
  const fileErrors = [...file.fileErrors];
  const listByColumn = new Map<string, { id: string; name: string }>();
  for (const h of file.header.filter((x) => x.startsWith(PRICE_PREFIX))) {
    const name = h.slice(PRICE_PREFIX.length);
    const l = refs.priceLists.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (l) listByColumn.set(h, l);
    else fileErrors.push({ column: h, code: 'price_list_unknown' });
  }
  const pathIndex = new Map<string, string>();
  for (const [id, c] of refs.categories) if (!c.archived && !hasArchivedAncestor(refs, id)) pathIndex.set(categoryPath(refs, id).toLowerCase(), id);

  const seenSku = new Map<string, number>();
  const seenBarcode = new Map<string, number>();
  const newCategories = new Set<string>();
  const priceTotals: ImportPlan['priceTotals'] = {};
  const rows: PlannedRow[] = [];

  for (const { rowNumber, cells } of file.rows) {
    const errors: PlannedRow['errors'] = [];
    const sku = cells.sku ?? '';
    const prior = sku ? existing.get(sku) : undefined;
    const row: PlannedRow = { rowNumber, key: sku || null, action: 'ERROR', errors, changes: null, newCategoryPath: null, product: null, prices: [] };
    rows.push(row);
    if (!sku) { errors.push({ column: 'sku', code: 'required' }); continue; }
    if (seenSku.has(sku.toLowerCase())) { errors.push({ column: 'sku', code: 'duplicate_in_file' }); continue; }
    seenSku.set(sku.toLowerCase(), rowNumber);
    if (prior?.archived) { errors.push({ column: 'sku', code: 'archived' }); continue; }
    if (prior && prior.type === 'MENU') { errors.push({ column: 'sku', code: 'menu_not_supported' }); continue; }
    if (!prior && conflicts.variantSkus.has(sku)) { errors.push({ column: 'sku', code: 'sku_taken' }); continue; }

    // Zellen auf die kanonische Darstellung bringen und mit dem Bestand zusammenführen
    const current = prior ? toCells(refs, prior) : {};
    const merged: Record<string, string> = { ...current };
    for (const col of [...BASE_COLUMNS, ...listByColumn.keys()]) {
      const raw = cells[col];
      if (raw === undefined || raw === '' || col === 'sku') continue;
      if (raw === CLEAR) {
        if (CLEARABLE.has(col) || col.startsWith(PRICE_PREFIX)) merged[col] = '';
        else errors.push({ column: col, code: 'not_clearable' });
        continue;
      }
      const n = normalize(col, raw);
      if ('error' in n) errors.push({ column: col, code: n.error });
      else merged[col] = n.value;
    }
    merged.sku = sku;
    if (!prior) {
      merged.type ??= 'SIMPLE';
      merged.active ??= '1';
    } else if (merged.type !== current.type) {
      errors.push({ column: 'type', code: 'type_change' });
    }

    // Verweise auflösen
    let categoryId: string | null = null;
    if (merged.category) {
      categoryId = pathIndex.get(merged.category.toLowerCase()) ?? null;
      if (!categoryId) {
        row.newCategoryPath = merged.category;
        categoryId = NEW_CATEGORY;
      }
    }
    const byKey = <T extends { id: string; archived: boolean }>(items: T[], match: (x: T) => boolean, col: string, value: string | undefined) => {
      if (!value) return null;
      const found = items.filter((x) => !x.archived && match(x));
      if (found.length !== 1) { errors.push({ column: col, code: found.length ? 'ambiguous' : 'unknown' }); return null; }
      return found[0]!.id;
    };
    const taxClassId = byKey(refs.taxClasses, (t) => t.key === merged.tax_class, 'tax_class', merged.tax_class);
    const courseId = byKey(refs.courses, (c) => c.nameFr.toLowerCase() === (merged.course ?? '').toLowerCase(), 'course', merged.course);
    const stationId = byKey(refs.stations, (s) => s.key === merged.station, 'station', merged.station);
    const labelKeys = merged.labels ? merged.labels.split(',') : [];
    if (labelKeys.some((k) => !refs.labelKeys.has(k))) errors.push({ column: 'labels', code: 'unknown' });
    const barcode = merged.barcode || null;
    if (barcode) {
      if (seenBarcode.has(barcode)) errors.push({ column: 'barcode', code: 'duplicate_in_file' });
      seenBarcode.set(barcode, rowNumber);
      const owner = conflicts.barcodeOwner.get(barcode);
      if (owner && owner !== sku) errors.push({ column: 'barcode', code: 'barcode_taken' });
    }

    const candidate = {
      type: merged.type,
      categoryId,
      name: { fr: merged.name_fr ?? '', de: merged.name_de ?? '', en: merged.name_en ?? '' },
      kitchenName: merged.kitchen_name ?? '',
      sku,
      barcode,
      taxClassId,
      defaultCourseId: courseId,
      productionStationId: stationId,
      allergenKeys: merged.allergens ? merged.allergens.split(',') : [],
      labelKeys,
      costPriceCents: merged.cost_price ? parseMoney(merged.cost_price) : null,
      active: merged.active === '1',
    };
    const parsed = createProductRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [field, sub] = issue.path as string[];
        const column = field === 'name' && sub ? `name_${sub}` : COLUMN_OF_FIELD[field ?? ''] ?? field ?? null;
        // fehlende Pflichtverweise melden wir als „required“ an der Spalte
        if (!errors.some((e) => e.column === column)) errors.push({ column, code: issue.code === 'invalid_type' ? 'required' : 'invalid' });
      }
    }

    // Preise
    for (const [col, l] of listByColumn) {
      const to = merged[col] ?? '';
      const from = current[col] ?? '';
      if (to) {
        const t = (priceTotals[l.name] ??= { count: 0, sumCents: 0 });
        t.count += 1;
        t.sumCents += parseMoney(to)!;
      }
      if (to !== from) {
        row.prices.push({ listId: l.id, cents: to ? parseMoney(to) : null });
        if (!opts.canEditPrices) errors.push({ column: col, code: 'price_permission' });
      }
    }

    const changedCols = [...BASE_COLUMNS, ...listByColumn.keys()].filter((c) => (merged[c] ?? '') !== (current[c] ?? ''));
    row.changes = Object.fromEntries(changedCols.map((c) => [c, { from: current[c] ?? '', to: merged[c] ?? '' }]));
    if (errors.length) { row.prices = []; continue; }
    if (row.newCategoryPath) newCategories.add(row.newCategoryPath);
    const full = parsed.data as unknown as Record<string, unknown>;
    if (!prior) {
      row.action = 'CREATE';
      row.product = { productId: null, version: null, fields: full };
    } else if (changedCols.length === 0) {
      row.action = 'UNCHANGED';
      row.changes = null;
    } else {
      row.action = 'UPDATE';
      const fields: Record<string, unknown> = {};
      for (const c of changedCols) {
        const f = FIELD_OF[c as BaseColumn];
        if (f) fields[f] = full[f];
      }
      row.product = Object.keys(fields).length ? { productId: prior.id, version: prior.version, fields } : null;
    }
  }
  const plan = { rows, newCategories: [...newCategories].sort(), fileErrors, priceTotals };
  const hash = createHash('sha256')
    .update(JSON.stringify({ ops: rows.map((r) => [r.rowNumber, r.action, r.product, r.prices, r.newCategoryPath, r.errors]), cats: plan.newCategories, fileErrors }))
    .digest('hex');
  return { ...plan, hash };
}

function hasArchivedAncestor(refs: Refs, id: string): boolean {
  let cur = refs.categories.get(id)?.parentId ?? null;
  for (let i = 0; cur && i < 20; i++) {
    const c = refs.categories.get(cur);
    if (!c || c.archived) return true;
    cur = c.parentId;
  }
  return false;
}
