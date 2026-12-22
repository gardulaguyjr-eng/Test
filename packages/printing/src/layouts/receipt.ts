import { translate, type Locale } from '@boho/translations';
import type { Block, PrintDocument } from '../document.js';
import { formatDateTime } from './format.js';

/**
 * Kassenbelege (PRT-013): Rechnung/Quittung, Gutschrift, Duplikat, Zwischenrechnung, Kassenabschluss.
 * Eingabe ist strukturell der Beleg-Snapshot aus `@boho/domain` (INV-009); das Layout rechnet nichts neu,
 * sondern druckt die gespeicherten Beträge, damit Papier und Archiv nie voneinander abweichen.
 */

interface Frac {
  num: number;
  den: number;
}
interface Party {
  name: string;
  addressLines: string[];
  vatNumber: string | null;
  /** weitere Pflichtangaben der Belegvorlage (z. B. RCS); nur auf der PDF-Rechnung */
  extra?: Record<string, string>;
}
export interface ReceiptInvoice {
  type: 'RECEIPT' | 'INVOICE' | 'CREDIT_NOTE';
  number: string | null;
  training: boolean;
  businessDate: string;
  issuedAt: string;
  order: { number: number; serviceType: 'TABLE' | 'COUNTER' | 'TAKEAWAY' } | null;
  splitPart: { index: number; of: number } | null;
  corrects: { number: string | null } | null;
  issuer: Party;
  customer: Party | null;
  lines: { kind: 'ITEM' | 'SHARE'; name: string | null; details: string[]; quantity: Frac; discountCents: number; grossBeforeDiscountCents: number; grossCents: number }[];
  taxSummary: { rateBp: number; grossCents: number; netCents: number; taxCents: number }[];
  totalGrossCents: number;
  totalNetCents: number;
  totalTaxCents: number;
  payments: { method: string; amountCents: number; tipCents: number }[];
  tipCents: number;
}
export interface ReceiptOptions {
  locale: Locale;
  timeZone: string;
  /** Tischnamen statt IDs; von der Bridge aus den Stammdaten */
  tableNames?: string[];
  /** Prüfwert des Belegs; gedruckt werden die ersten 16 Zeichen */
  hash?: string | null;
  /** Duplikat: laufende Nummer, `null` wenn unbekannt */
  duplicate?: { copyNo: number | null } | null;
}

/** Betrag in Euro, deterministisch und unabhängig von der Systemsprache */
export function formatMoney(cents: number, locale: Locale): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return locale === 'en' ? `${sign}€${euros}.${rest}` : `${sign}${euros},${rest} €`;
}

/** Steuersatz aus Basispunkten: 1700 → „17 %“, 1550 → „15,5 %“ */
export function formatRate(bp: number, locale: Locale): string {
  const whole = Math.floor(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  const num = frac ? `${whole}${locale === 'en' ? '.' : ','}${frac}` : String(whole);
  return locale === 'en' ? `${num}%` : `${num} %`;
}

export function formatQuantity(q: Frac): string {
  if (q.den === 1) return String(q.num);
  const whole = Math.floor(q.num / q.den);
  const rest = q.num % q.den;
  return whole > 0 ? `${whole} ${rest}/${q.den}` : `${rest}/${q.den}`;
}

// doppelte Höhe statt doppelter Breite, damit auch lange Kennzeichnungen auf eine Zeile passen
const big = { align: 'center', bold: true, size: 'tall', invert: true } as const;

function partyBlocks(p: Party, t: (k: string, v?: Record<string, string | number>) => string, style?: { align: 'center' }): Block[] {
  return [
    { kind: 'text', text: p.name, style: { ...style, bold: true } },
    ...p.addressLines.map((a): Block => ({ kind: 'text', text: a, ...(style ? { style } : {}) })),
    ...(p.vatNumber ? [{ kind: 'text', text: t('vat', { vat: p.vatNumber }), ...(style ? { style } : {}) } as Block] : []),
  ];
}

export function buildInvoiceReceipt(inv: ReceiptInvoice, opts: ReceiptOptions): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.receipt.${key}`, vars);
  const money = (c: number) => formatMoney(c, opts.locale);
  const { date, time } = formatDateTime(inv.issuedAt, opts.timeZone);
  const blocks: Block[] = [];
  // Kennzeichnungen zuerst und unübersehbar (INV-017, INV-009)
  if (inv.training) blocks.push({ kind: 'text', text: t('training'), style: big });
  if (opts.duplicate) blocks.push({ kind: 'text', text: opts.duplicate.copyNo ? t('duplicate', { copy: opts.duplicate.copyNo }) : t('duplicateNoCount'), style: big });
  blocks.push(...partyBlocks(inv.issuer, t, { align: 'center' }), { kind: 'rule', char: '=' });
  blocks.push({ kind: 'text', text: t(`title.${inv.type}`), style: { align: 'center', bold: true, size: 'tall' } });
  if (inv.number) blocks.push({ kind: 'text', text: t('number', { number: inv.number }), style: { align: 'center', bold: true } });
  blocks.push({ kind: 'text', text: t('date', { date, time }) });
  const [y, m, d] = inv.businessDate.split('-');
  blocks.push({ kind: 'text', text: t('businessDate', { date: `${d}.${m}.${y}` }) });
  if (inv.order) {
    if (inv.order.serviceType === 'TAKEAWAY') blocks.push({ kind: 'text', text: t('takeaway') });
    else if (opts.tableNames?.length) blocks.push({ kind: 'text', text: t('table', { tables: opts.tableNames.join(', ') }) });
    blocks.push({ kind: 'text', text: t('order', { number: inv.order.number }) });
  }
  if (inv.splitPart) blocks.push({ kind: 'text', text: t('part', { index: inv.splitPart.index, of: inv.splitPart.of }) });
  if (inv.corrects) blocks.push({ kind: 'text', text: t('corrects', { number: inv.corrects.number ?? '—' }), style: { bold: true } });
  if (inv.customer) blocks.push({ kind: 'rule' }, { kind: 'text', text: t('customer') }, ...partyBlocks(inv.customer, t));
  blocks.push({ kind: 'rule' });
  for (const l of inv.lines) {
    const label = l.kind === 'SHARE' ? t('share') : `${formatQuantity(l.quantity)} × ${l.name ?? ''}`;
    blocks.push({ kind: 'columns', left: label, right: money(l.grossBeforeDiscountCents) });
    for (const det of l.details) blocks.push({ kind: 'text', text: `  ${det}` });
    if (l.discountCents !== 0) blocks.push({ kind: 'columns', left: `  ${t('discount')}`, right: money(-l.discountCents) });
  }
  blocks.push({ kind: 'rule', char: '=' }, { kind: 'columns', left: t('total'), right: money(inv.totalGrossCents), style: { bold: true, size: 'tall' } }, { kind: 'rule' });
  // Steuerzusammenfassung je Satz (TAX-006)
  blocks.push({ kind: 'text', text: t('taxHeader'), style: { bold: true } });
  for (const r of inv.taxSummary) {
    blocks.push({ kind: 'text', text: t('taxRow', { rate: formatRate(r.rateBp, opts.locale), net: money(r.netCents), tax: money(r.taxCents), gross: money(r.grossCents) }) });
  }
  blocks.push({ kind: 'columns', left: t('totalNet'), right: money(inv.totalNetCents) }, { kind: 'columns', left: t('totalTax'), right: money(inv.totalTaxCents) });
  if (inv.payments.length) {
    blocks.push({ kind: 'rule' }, { kind: 'text', text: t('payments') });
    for (const p of inv.payments) blocks.push({ kind: 'columns', left: t(`method.${p.method}`), right: money(p.amountCents) });
  }
  // Trinkgeld getrennt vom Umsatz ausgewiesen (INV-018, DEC-065)
  if (inv.tipCents) blocks.push({ kind: 'columns', left: t('tip'), right: money(inv.tipCents) });
  blocks.push({ kind: 'rule' });
  if (opts.hash) blocks.push({ kind: 'text', text: t('hash', { hash: opts.hash.slice(0, 16) }), style: { align: 'center' } });
  if (inv.training) blocks.push({ kind: 'text', text: t('training'), style: big });
  else blocks.push({ kind: 'text', text: t('thanks'), style: { align: 'center' } });
  return { blocks };
}

export interface ProvisionalInput {
  orderNumber: number;
  tableNames: string[];
  count: number;
  totalCents: number;
  openCents: number;
  lines: { name: string; quantity: number; grossCents: number }[];
  at: string;
  issuer: Party;
}

/** Zwischenrechnung: ohne Nummer, oben und unten deutlich gekennzeichnet (PRT-013) */
export function buildProvisionalReceipt(input: ProvisionalInput, opts: { locale: Locale; timeZone: string }): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.receipt.${key}`, vars);
  const money = (c: number) => formatMoney(c, opts.locale);
  const { date, time } = formatDateTime(input.at, opts.timeZone);
  const blocks: Block[] = [
    { kind: 'text', text: t('provisional'), style: big },
    ...partyBlocks(input.issuer, t, { align: 'center' }),
    { kind: 'rule' },
    { kind: 'text', text: t('provisionalCount', { count: input.count }) },
    { kind: 'text', text: t('date', { date, time }) },
    ...(input.tableNames.length ? [{ kind: 'text', text: t('table', { tables: input.tableNames.join(', ') }) } as Block] : []),
    { kind: 'text', text: t('order', { number: input.orderNumber }) },
    { kind: 'rule' },
    ...input.lines.map((l): Block => ({ kind: 'columns', left: `${l.quantity} × ${l.name}`, right: money(l.grossCents) })),
    { kind: 'rule', char: '=' },
    { kind: 'columns', left: t('total'), right: money(input.totalCents), style: { bold: true } },
  ];
  if (input.openCents !== input.totalCents) blocks.push({ kind: 'columns', left: t('open'), right: money(input.openCents), style: { bold: true } });
  blocks.push({ kind: 'rule' }, { kind: 'text', text: t('provisional'), style: big });
  return { blocks };
}

export interface CashClosingInput {
  registerName: string;
  openedAt: string;
  closedAt: string;
  totals: { openingFloatCents: number; salesCents: number; refundsCents: number; payInCents: number; payOutCents: number; tipOutCents: number; safeDropCents: number; correctionsCents: number; drawerOpensWithoutSale: number; expectedCents: number };
  countedCents: number;
  differenceCents: number;
  /** erneuter Ausdruck (CASH-007) */
  duplicate?: boolean;
}

/** Kassensitzungsbericht (CASH-007, PRT-013) */
export function buildCashClosing(input: CashClosingInput, opts: { locale: Locale; timeZone: string }): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.receipt.${key}`, vars);
  const money = (c: number) => formatMoney(c, opts.locale);
  const o = formatDateTime(input.openedAt, opts.timeZone);
  const c = formatDateTime(input.closedAt, opts.timeZone);
  const x = input.totals;
  const row = (key: string, cents: number): Block => ({ kind: 'columns', left: t(`cash.${key}`), right: money(cents) });
  return {
    blocks: [
      ...(input.duplicate ? [{ kind: 'text', text: t('duplicateNoCount'), style: big } as Block] : []),
      { kind: 'text', text: t('cash.title'), style: { align: 'center', bold: true, size: 'tall' } },
      { kind: 'text', text: t('cash.register', { register: input.registerName }) },
      { kind: 'text', text: t('cash.opened', o) },
      { kind: 'text', text: t('cash.closed', c) },
      { kind: 'rule' },
      row('opening', x.openingFloatCents),
      row('sales', x.salesCents),
      row('refunds', -x.refundsCents),
      row('payIn', x.payInCents),
      row('payOut', -x.payOutCents),
      row('tipOut', -x.tipOutCents),
      row('safeDrop', -x.safeDropCents),
      row('corrections', x.correctionsCents),
      { kind: 'columns', left: t('cash.noSale'), right: String(x.drawerOpensWithoutSale) },
      { kind: 'rule', char: '=' },
      row('expected', x.expectedCents),
      row('counted', input.countedCents),
      { kind: 'columns', left: t('cash.difference'), right: money(input.differenceCents), style: { bold: true } },
    ],
  };
}

/** Gutscheinbon (Modul 3.6b, VOU-001): Wert, Code, Gültigkeit; ein Nachdruck ist als Duplikat gekennzeichnet */
export interface VoucherReceiptInput {
  code: string;
  amountCents: number;
  validUntil: string;
  invoiceNumber: string | null;
  issuedAt: string;
  issuer: Party;
  duplicate?: boolean;
}

export function buildVoucherReceipt(input: VoucherReceiptInput, opts: { locale: Locale; timeZone: string }): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.voucher.${key}`, vars);
  const [y, m, d] = input.validUntil.split('-');
  const at = formatDateTime(input.issuedAt, opts.timeZone);
  return {
    blocks: [
      ...(input.duplicate ? [{ kind: 'text', text: translate(opts.locale, 'print.receipt.duplicateNoCount'), style: big } as Block] : []),
      ...partyBlocks(input.issuer, (k, v) => translate(opts.locale, `print.receipt.${k}`, v), { align: 'center' }),
      { kind: 'rule', char: '=' },
      { kind: 'text', text: t('title'), style: { align: 'center', bold: true, size: 'tall' } },
      { kind: 'text', text: formatMoney(input.amountCents, opts.locale), style: { align: 'center', bold: true, size: 'large' } },
      { kind: 'feed', lines: 1 },
      { kind: 'text', text: t('code'), style: { align: 'center' } },
      { kind: 'text', text: formatCode(input.code), style: { align: 'center', bold: true, size: 'tall' } },
      { kind: 'feed', lines: 1 },
      { kind: 'text', text: t('validUntil', { date: `${d}.${m}.${y}` }), style: { align: 'center' } },
      ...(input.invoiceNumber ? [{ kind: 'text', text: t('invoice', { number: input.invoiceNumber }), style: { align: 'center' } } as Block] : []),
      { kind: 'text', text: t('issuedAt', at), style: { align: 'center' } },
      { kind: 'rule' },
      { kind: 'text', text: t('note'), style: { align: 'center' } },
    ],
  };
}

/** Lesbare Vierergruppen; die Prüfung erkennt den Code auch ohne Bindestriche */
const formatCode = (c: string) => c.replace(/(.{4})(?=.)/g, '$1-');
