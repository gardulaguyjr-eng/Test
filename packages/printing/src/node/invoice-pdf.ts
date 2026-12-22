import PDFDocument from 'pdfkit';
import { translate, type Locale } from '@boho/translations';
import { formatDateTime } from '../layouts/format.js';
import { formatMoney, formatQuantity, formatRate, type ReceiptInvoice } from '../layouts/receipt.js';

export interface InvoicePdfOptions {
  locale: Locale;
  timeZone: string;
  /** Prüfwert des Belegs (INV-009); erscheint in der Fußzeile jeder Seite */
  hash: string;
  /** Tischnamen statt IDs */
  tableNames?: string[];
  /**
   * Kopie: jede nachträglich aus dem Archiv erzeugte PDF ist als Kopie gekennzeichnet (INV-012),
   * außer sie wird beim Ausstellen als Original versandt.
   */
  copy: boolean;
}

const A4 = { width: 595.28, height: 841.89 };
const M = 50;
const W = A4.width - 2 * M;
const FOOTER_Y = A4.height - 40;

/**
 * Rechnung als PDF im A4-Format (INV-008, PRT-015). Gleiche Inhalte wie der Bon (gleiche Übersetzungen,
 * Beträge aus dem unveränderten Beleg-Snapshot), nichts wird neu berechnet. Deterministisch: gleiche
 * Eingabe ergibt dieselben Bytes (Erstellungsdatum = Ausstellungszeitpunkt), damit Kopien prüfbar bleiben.
 * Schrift: eingebaute Helvetica (WinAnsi), deckt €, Umlaute und französische Akzente ab.
 */
export function renderInvoicePdf(inv: ReceiptInvoice, opts: InvoicePdfOptions): Promise<Buffer> {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.receipt.${key}`, vars);
  const p = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.pdf.${key}`, vars);
  const money = (c: number) => formatMoney(c, opts.locale);
  const issued = new Date(inv.issuedAt);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: M, bottom: 60, left: M, right: M },
    bufferPages: true,
    compress: true,
    info: { Title: `${t(`title.${inv.type}`)} ${inv.number ?? ''}`.trim(), Author: inv.issuer.name, Creator: 'BOHO OS', Producer: 'BOHO OS', CreationDate: issued, ModDate: issued },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const party = (x: ReceiptInvoice['issuer'], at: { x: number; y: number; width: number }, bold = true) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).text(x.name, at.x, at.y, { width: at.width });
    doc.font('Helvetica').fontSize(9);
    for (const a of x.addressLines) doc.text(a, { width: at.width });
    if (x.vatNumber) doc.text(t('vat', { vat: x.vatNumber }), { width: at.width });
    for (const [k, v] of Object.entries(x.extra ?? {})) doc.text(`${k.toUpperCase()} : ${v}`, { width: at.width });
    return doc.y;
  };

  // Kennzeichnungen zuerst und unübersehbar (INV-017, INV-012)
  let y = M;
  const banner = (text: string) => {
    doc.save().rect(M, y, W, 22).fill('#1b1917').restore();
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11).text(text, M, y + 6, { width: W, align: 'center' }).fillColor('#000000');
    y += 30;
  };
  if (inv.training) banner(t('training'));
  if (opts.copy) banner(p('copy'));

  // Kopf: Aussteller links, Belegart und Nummer rechts
  const headTop = y;
  const leftEnd = party(inv.issuer, { x: M, y: headTop, width: W / 2 - 10 });
  doc.font('Helvetica-Bold').fontSize(18).text(t(`title.${inv.type}`), M + W / 2, headTop, { width: W / 2, align: 'right' });
  doc.font('Helvetica').fontSize(10);
  if (inv.number) doc.text(t('number', { number: inv.number }), { width: W / 2, align: 'right' });
  const { date, time } = formatDateTime(issued, opts.timeZone);
  doc.text(t('date', { date, time }), { width: W / 2, align: 'right' });
  const [by, bm, bd] = inv.businessDate.split('-');
  doc.text(t('businessDate', { date: `${bd}.${bm}.${by}` }), { width: W / 2, align: 'right' });
  if (inv.order) {
    if (inv.order.serviceType === 'TAKEAWAY') doc.text(t('takeaway'), { width: W / 2, align: 'right' });
    else if (opts.tableNames?.length) doc.text(t('table', { tables: opts.tableNames.join(', ') }), { width: W / 2, align: 'right' });
    doc.text(t('order', { number: inv.order.number }), { width: W / 2, align: 'right' });
  }
  if (inv.splitPart) doc.text(t('part', { index: inv.splitPart.index, of: inv.splitPart.of }), { width: W / 2, align: 'right' });
  y = Math.max(leftEnd, doc.y) + 18;

  // Kunde (INV-007)
  if (inv.customer) {
    doc.font('Helvetica').fontSize(8).fillColor('#555555').text(p('billTo').toUpperCase(), M, y).fillColor('#000000');
    y = party(inv.customer, { x: M, y: doc.y + 2, width: W / 2 }) + 14;
  }
  if (inv.corrects) {
    doc.font('Helvetica-Bold').fontSize(10).text(t('corrects', { number: inv.corrects.number ?? '—' }), M, y);
    y = doc.y + 10;
  }

  // Positionen
  const col = { qty: M, desc: M + 45, amount: M + W - 110 };
  const header = () => {
    doc.font('Helvetica-Bold').fontSize(9);
    doc.text(p('quantity'), col.qty, y, { width: 40 });
    doc.text(p('description'), col.desc, y, { width: col.amount - col.desc - 10 });
    doc.text(p('amount'), col.amount, y, { width: 110, align: 'right' });
    y = doc.y + 4;
    doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).stroke();
    y += 6;
  };
  const ensure = (h: number) => {
    if (y + h > A4.height - 80) {
      doc.addPage();
      y = M;
      header();
    }
  };
  header();
  for (const l of inv.lines) {
    const desc = l.kind === 'SHARE' ? t('share') : (l.name ?? '');
    const details = l.details.join(' · ');
    const h = doc.heightOfString(desc, { width: col.amount - col.desc - 10 }) + (details ? 12 : 0) + (l.discountCents ? 12 : 0) + 4;
    ensure(h);
    doc.font('Helvetica').fontSize(9);
    doc.text(l.kind === 'SHARE' ? '' : formatQuantity(l.quantity), col.qty, y, { width: 40 });
    doc.text(money(l.grossBeforeDiscountCents), col.amount, y, { width: 110, align: 'right' });
    doc.text(desc, col.desc, y, { width: col.amount - col.desc - 10 });
    if (details) doc.fontSize(8).fillColor('#555555').text(details, col.desc, doc.y, { width: col.amount - col.desc - 10 }).fillColor('#000000').fontSize(9);
    if (l.discountCents) {
      const dy = doc.y;
      doc.text(t('discount'), col.desc, dy, { width: 200 });
      doc.text(money(-l.discountCents), col.amount, dy, { width: 110, align: 'right' });
    }
    y = doc.y + 4;
  }
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).stroke();
  y += 8;
  ensure(30);
  doc.font('Helvetica-Bold').fontSize(12).text(p('total'), col.desc, y, { width: 200 });
  doc.text(money(inv.totalGrossCents), col.amount - 40, y, { width: 150, align: 'right' });
  y = doc.y + 16;

  // Steuerzusammenfassung je Satz (TAX-006)
  const tc = { rate: M + W - 330, net: M + W - 240, tax: M + W - 150, gross: M + W - 70 };
  ensure(30 + inv.taxSummary.length * 14);
  doc.font('Helvetica-Bold').fontSize(9);
  doc.text(p('rate'), tc.rate, y, { width: 80, align: 'right' });
  doc.text(p('net'), tc.net, y, { width: 80, align: 'right' });
  doc.text(p('tax'), tc.tax, y, { width: 70, align: 'right' });
  doc.text(p('gross'), tc.gross, y, { width: 70, align: 'right' });
  y = doc.y + 3;
  doc.font('Helvetica');
  for (const r of [...inv.taxSummary, null]) {
    const row = r ?? { rateBp: -1, netCents: inv.totalNetCents, taxCents: inv.totalTaxCents, grossCents: inv.totalGrossCents };
    if (!r) doc.font('Helvetica-Bold');
    doc.text(r ? formatRate(r.rateBp, opts.locale) : '', tc.rate, y, { width: 80, align: 'right' });
    doc.text(money(row.netCents), tc.net, y, { width: 80, align: 'right' });
    doc.text(money(row.taxCents), tc.tax, y, { width: 70, align: 'right' });
    doc.text(money(row.grossCents), tc.gross, y, { width: 70, align: 'right' });
    y = doc.y + 2;
  }
  y += 12;

  // Zahlungen und Trinkgeld getrennt vom Umsatz (INV-018)
  if (inv.payments.length || inv.tipCents) {
    ensure(20 + (inv.payments.length + 1) * 13);
    doc.font('Helvetica-Bold').fontSize(9).text(p('payments'), M, y);
    doc.font('Helvetica');
    for (const pay of inv.payments) {
      const py = doc.y;
      doc.text(t(`method.${pay.method}`), M, py, { width: 250 });
      doc.text(money(pay.amountCents), M + 250, py, { width: 100, align: 'right' });
    }
    if (inv.tipCents) {
      const py = doc.y;
      doc.text(t('tip'), M, py, { width: 250 });
      doc.text(money(inv.tipCents), M + 250, py, { width: 100, align: 'right' });
    }
  }

  // Fußzeile mit Prüfwert und Seitenzahl auf jeder Seite
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Fußzeile liegt im unteren Rand: Rand kurz aufheben, sonst bricht pdfkit auf eine leere Seite um
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#555555')
      .text(p('footer', { hash: opts.hash.slice(0, 16), page: i + 1, pages: range.count }), M, FOOTER_Y, { width: W, align: 'center', lineBreak: false })
      .fillColor('#000000');
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
