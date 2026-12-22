import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ReceiptInvoice } from '../layouts/receipt.js';
import { renderInvoicePdf } from './invoice-pdf.js';

const inv: ReceiptInvoice = {
  type: 'INVOICE', number: 'F-000001', training: false, businessDate: '2026-12-21', issuedAt: '2026-12-21T19:45:00.000Z',
  order: { number: 3, serviceType: 'TABLE' }, splitPart: null, corrects: null,
  issuer: { name: 'Restaurant Démo SARL', addressLines: ['1, rue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU00000000', extra: { rcs: 'B000000' } },
  customer: { name: 'Firma Beispiel SA', addressLines: ['2, place Démo'], vatNumber: 'LU11111111' },
  lines: [
    { kind: 'ITEM', name: 'Burger Démo', details: ['Saignant'], quantity: { num: 2, den: 1 }, discountCents: 0, grossBeforeDiscountCents: 3_700, grossCents: 3_700 },
    { kind: 'ITEM', name: 'Bière pression', details: [], quantity: { num: 3, den: 1 }, discountCents: 150, grossBeforeDiscountCents: 1_350, grossCents: 1_200 },
  ],
  taxSummary: [{ rateBp: 300, grossCents: 3_700, netCents: 3_592, taxCents: 108 }, { rateBp: 1700, grossCents: 1_200, netCents: 1_026, taxCents: 174 }],
  totalGrossCents: 4_900, totalNetCents: 4_618, totalTaxCents: 282, payments: [{ method: 'TRANSFER', amountCents: 4_900, tipCents: 0 }], tipCents: 0,
};
const opts = { locale: 'fr' as const, timeZone: 'Europe/Luxembourg', hash: 'c5fde5810c1f0639aabbccdd', tableNames: ['1'], copy: false };

const winAnsi = new TextDecoder('windows-1252');
/** Text aller Seiten: Inhaltsströme entpacken, Hex-Zeichenketten der Standardschrift (WinAnsi) lesen */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const tj of content.matchAll(/\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g)) {
      const hexes = tj[1] ? [...tj[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((h) => h[1]!) : [tj[2]!];
      out.push(hexes.map((h) => winAnsi.decode(Buffer.from(h, 'hex'))).join(''));
    }
  }
  return out.join('\n');
}
const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('[TST-063] [INV-008] [PRT-015] Rechnung als PDF', () => {
  it('[INV-008] A4-PDF mit Aussteller, Kunde, Nummer, Positionen, Steuern je Satz und Prüfwert; deterministisch', async () => {
    const a = await renderInvoicePdf(inv, opts);
    const b = await renderInvoicePdf(inv, opts);
    expect(a.subarray(0, 5).toString()).toBe('%PDF-');
    expect(a.equals(b)).toBe(true);
    expect(pages(a)).toBe(1);
    const text = pdfText(a);
    for (const s of ['Restaurant Démo SARL', 'N° TVA : LU00000000', 'RCS : B000000', 'FACTURE', 'N° F-000001', 'Firma Beispiel SA', 'N° TVA : LU11111111', 'Burger Démo', 'Remise', '-1,50 €', '49,00 €', '35,92 €', '1,74 €', 'Virement', 'c5fde5810c1f0639']) {
      expect(text).toContain(s);
    }
    expect(text).not.toContain('COPIE');
  });
  it('[INV-012] [I18N-007] Kopie aus dem Archiv gekennzeichnet; Sprache wählbar', async () => {
    const de = pdfText(await renderInvoicePdf(inv, { ...opts, locale: 'de', copy: true }));
    expect(de).toContain('KOPIE');
    expect(de).toContain('RECHNUNG');
    expect(de).toContain('Rechnung an'.toUpperCase());
    const en = pdfText(await renderInvoicePdf(inv, { ...opts, locale: 'en' }));
    expect(en).toContain('INVOICE');
    expect(en).toContain('€49.00');
  });
  it('[INV-017] Schulungsbeleg deutlich gekennzeichnet', async () => {
    const text = pdfText(await renderInvoicePdf({ ...inv, training: true, number: null }, opts));
    expect(text).toContain('FORMATION');
  });
  it('[INV-008] viele Positionen: Folgeseiten mit Kopfzeile, Seitenzahl auf jeder Seite', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...inv.lines[0]!, name: `Article ${i + 1}` }));
    const pdf = await renderInvoicePdf({ ...inv, lines: many }, opts);
    const n = pages(pdf);
    expect(n).toBeGreaterThan(1);
    const text = pdfText(pdf);
    expect(text).toContain('Article 80');
    expect(text).toContain(`Page ${n}/${n}`);
    expect(text.split('Désignation').length - 1).toBe(n);
  });
});
