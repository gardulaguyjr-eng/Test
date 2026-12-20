import Papa from 'papaparse';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { MAX_IMPORT_ROWS } from '@boho/validation';

/**
 * Dateiformat des Artikel-Imports/-Exports (GEN-008, CAT-019). Spaltennamen sind technische
 * Schlüssel (sprachneutral, stabil); dokumentiert in docs/user-guides/katalog-import.md.
 */
export const BASE_COLUMNS = [
  'sku', 'type', 'category', 'name_fr', 'name_de', 'name_en', 'kitchen_name', 'tax_class', 'course', 'station',
  'allergens', 'labels', 'cost_price', 'barcode', 'active',
] as const;
export type BaseColumn = (typeof BASE_COLUMNS)[number];
/** Preisspalten: `price:<Name der Preisliste>` */
export const PRICE_PREFIX = 'price:';
/** Leere Zelle = unverändert (bzw. Standard bei Neuanlage); dieser Wert löscht ein optionales Feld oder einen Preis. */
export const CLEAR = '-';

export interface ParsedFile {
  header: string[];
  /** Datenzeilen mit Zeilennummer der Datei (Kopfzeile = 1) */
  rows: { rowNumber: number; cells: Record<string, string> }[];
  fileErrors: { column: string | null; code: string }[];
}

export class ImportFileError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

async function readCells(format: 'csv' | 'xlsx', content: Buffer): Promise<string[][]> {
  if (format === 'xlsx') {
    // ZIP-Signatur prüfen, bevor die Bibliothek die Datei liest
    if (content.length < 4 || content.readUInt32BE(0) !== 0x504b0304) throw new ImportFileError('not_xlsx');
    try {
      // Zahlen als Text lesen: keine Fließkommazahlen bei Preisen (Regel 17)
      const rows = await readSheet(content, { parseNumber: (s: string) => s, trim: true });
      return rows.map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c))));
    } catch {
      throw new ImportFileError('not_xlsx');
    }
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    throw new ImportFileError('not_utf8');
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  // Trennzeichen automatisch: Semikolon (Excel FR/DE) oder Komma
  const res = Papa.parse<string[]>(text, { delimitersToGuess: [';', ',', '\t'], skipEmptyLines: 'greedy' });
  if (res.errors.some((e) => e.type === 'Quotes')) throw new ImportFileError('csv_quotes');
  return res.data;
}

/** Gegenstück zum Formel-Schutz des Exports (CSV-Injection): führendes ' vor = + - @ entfernen. */
const unescapeFormula = (v: string) => (/^'[=+\-@]/.test(v) ? v.slice(1) : v);

export async function parseImportFile(format: 'csv' | 'xlsx', content: Buffer): Promise<ParsedFile> {
  const cells = await readCells(format, content);
  const fileErrors: ParsedFile['fileErrors'] = [];
  const [head, ...data] = cells;
  if (!head) throw new ImportFileError('empty');
  const header = head.map((h) => h.trim());
  const lower = header.map((h) => (h.toLowerCase().startsWith(PRICE_PREFIX) ? PRICE_PREFIX + h.slice(PRICE_PREFIX.length).trim() : h.toLowerCase()));
  for (const [i, h] of lower.entries()) {
    if (!h) fileErrors.push({ column: `#${i + 1}`, code: 'column_empty' });
    else if (!(BASE_COLUMNS as readonly string[]).includes(h) && !h.startsWith(PRICE_PREFIX)) fileErrors.push({ column: header[i]!, code: 'column_unknown' });
    else if (lower.indexOf(h) !== i) fileErrors.push({ column: header[i]!, code: 'column_duplicate' });
  }
  if (!lower.includes('sku')) fileErrors.push({ column: 'sku', code: 'column_missing' });
  if (data.length > MAX_IMPORT_ROWS) throw new ImportFileError('too_many_rows');
  const rows = data
    .map((r, idx) => ({ rowNumber: idx + 2, cells: Object.fromEntries(lower.map((h, i) => [h, unescapeFormula((r[i] ?? '').trim())])) }))
    .filter((r) => Object.values(r.cells).some((v) => v !== ''));
  return { header: lower, rows, fileErrors };
}

export async function writeExportFile(format: 'csv' | 'xlsx', header: string[], rows: string[][]): Promise<Buffer> {
  if (format === 'csv') {
    // Semikolon und BOM: Excel in FR/DE öffnet die Datei direkt richtig
    return Buffer.from('\ufeff' + Papa.unparse([header, ...rows], { delimiter: ';', newline: '\r\n', escapeFormulae: true }), 'utf8');
  }
  // Alle Zellen als Text, damit Preise und Barcodes nicht als Zahl umgedeutet werden
  const data = [header, ...rows].map((r) => r.map((v) => ({ value: v, type: String })));
  return (writeXlsxFile as unknown as (d: unknown, o: unknown) => { toBuffer(): Promise<Buffer> })(data, { sheet: 'products' }).toBuffer();
}
