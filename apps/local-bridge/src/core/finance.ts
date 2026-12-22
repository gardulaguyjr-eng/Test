import {
  businessDate,
  isRegisterCommand,
  resolveTaxRate,
  RECEIPT_LOCALES,
  type CommandEnvelope,
  type DomainEvent,
  type FinanceStamp,
  type InvoiceSnapshot,
  type LocationState,
  type ReceiptLocale,
  type SaleContext,
} from '@boho/domain';
import type { CashClosingInput, VoucherReceiptInput, ProvisionalInput, ReceiptInvoice } from '@boho/printing';
import type { Locale } from '@boho/translations';
import type { MasterDataSnapshot } from '@boho/validation';

const isReceiptLocale = (v: string): v is ReceiptLocale => (RECEIPT_LOCALES as readonly string[]).includes(v);
import type { Db } from '../store/database.js';

/**
 * Kasse auf der Bridge (Modul 3.3, DEC-064): Fakten für Kassenbefehle (`stamp`), Belegarchiv und
 * Kassenbelege für die Druckwarteschlange. Die Bridge ist Vergabestelle der Belegnummern ihres Standorts
 * (INV-005); Nummer, Prüfwert und Snapshot entstehen im Domänen-Automaten und werden hier nur abgelegt.
 */

type Finance = NonNullable<MasterDataSnapshot['finance']>;

export class FinanceError extends Error {
  constructor(
    readonly code: 'FINANCE_NOT_CONFIGURED' | 'INVOICE_NOT_FOUND' | 'TAX_CONFIG_INVALID',
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface InvoiceRow {
  invoice_id: string;
  number: string | null;
  hash: string;
  snapshot: string;
}

export function loadInvoice(db: Db, invoiceId: string): { snapshot: InvoiceSnapshot; hash: string } | null {
  const row = db.prepare('SELECT invoice_id, number, hash, snapshot FROM invoices WHERE invoice_id = ?').get(invoiceId) as InvoiceRow | undefined;
  return row ? { snapshot: JSON.parse(row.snapshot) as InvoiceSnapshot, hash: row.hash } : null;
}

function creditsOf(db: Db, invoiceId: string): InvoiceSnapshot[] {
  const rows = db.prepare('SELECT snapshot FROM invoices WHERE corrects_id = ? ORDER BY location_seq').all(invoiceId) as { snapshot: string }[];
  return rows.map((r) => JSON.parse(r.snapshot) as InvoiceSnapshot);
}

const registerOfDevice = (f: Finance, deviceId: string) => f.registers.find((r) => r.deviceIds.includes(deviceId)) ?? null;

/** Steuersätze aller Klassen für Verkaufsart und Geschäftstag (TAX-002); Lücken meldet der Automat */
function ratesFor(f: Finance, saleContext: SaleContext, serviceDate: string): Record<string, number> {
  const rates: Record<string, number> = {};
  for (const taxClassId of [...new Set(f.taxRates.map((r) => r.taxClassId))].sort()) {
    try {
      rates[taxClassId] = resolveTaxRate(f.taxRates, { taxClassId, saleContext, serviceDate });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'TAX_RATE_MISSING') continue;
      throw new FinanceError('TAX_CONFIG_INVALID', { taxClassId, reason: code ?? 'unknown' });
    }
  }
  return rates;
}

/**
 * Fakten für einen Kassenbefehl. Für andere Befehle `undefined`. Für Gutschrift und Duplikat wird das
 * Original samt bisherigen Gutschriften aus dem Archiv beigelegt; der Automat prüft den Prüfwert.
 */
export function financeStamp(md: MasterDataSnapshot, state: LocationState, env: CommandEnvelope, db: Db, now: Date): FinanceStamp | undefined {
  const c = env.command;
  if (!isRegisterCommand(c)) return undefined;
  const f = md.finance;
  if (!f) throw new FinanceError('FINANCE_NOT_CONFIGURED');
  const day = businessDate(now, md.timeZone, f.businessDayStart);
  let saleContext: SaleContext = 'DINE_IN';
  const bill = 'billId' in c ? state.register?.bills[c.billId] : undefined;
  const orderId = 'orderId' in c ? c.orderId : bill?.orderId;
  if (orderId && state.orders[orderId]?.serviceType === 'TAKEAWAY') saleContext = 'TAKEAWAY';
  const stamp: FinanceStamp = {
    tenantId: md.tenantId,
    businessDate: day,
    registerId: registerOfDevice(f, env.deviceId)?.id ?? null,
    training: f.trainingDeviceIds.includes(env.deviceId),
    locale: f.receiptLocale,
    taxRounding: f.taxRounding,
    rates: c.type === 'bill.issue' ? ratesFor(f, saleContext, day) : {},
    issuer: f.issuer,
    ...(f.invoiceRules ? { invoiceRules: f.invoiceRules } : {}),
    sequences: f.sequences,
    tableAfterClose: f.tableAfterClose,
  };
  // Kartenterminal der Kasse dieses Geräts (PAY-014); ohne Terminal lehnt der Automat ab
  if (c.type === 'payment.card.start') {
    const terminalId = registerOfDevice(f, env.deviceId)?.terminalId ?? null;
    if (terminalId) stamp.card = { terminalId };
  }
  if (c.type === 'invoice.credit' || c.type === 'invoice.duplicate') {
    const id = c.type === 'invoice.credit' ? c.originalInvoiceId : c.invoiceId;
    const original = loadInvoice(db, id) ?? (() => { throw new FinanceError('INVOICE_NOT_FOUND', { invoiceId: id }); })();
    stamp.original = original.snapshot;
    if (c.type === 'invoice.credit') stamp.previousCredits = creditsOf(db, id);
  }
  return stamp;
}

/** Belege eines angenommenen Befehls ins Archiv (gleiche Transaktion wie der Journal-Eintrag) */
export function archiveInvoices(db: Db, events: readonly DomainEvent[], locationSeq: number): void {
  const ins = db.prepare(
    `INSERT INTO invoices (invoice_id, type, number, sequence_id, sequence_no, training, business_date, order_id, corrects_id, total_gross_cents, hash, previous_hash, snapshot, location_seq, issued_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of events) {
    if (e.type !== 'invoice.issued') continue;
    const s = e.invoice;
    ins.run(s.invoiceId, s.type, s.number, s.sequenceId, s.sequenceNo, s.training ? 1 : 0, s.businessDate, s.order?.orderId ?? null, s.corrects?.invoiceId ?? null, s.totalGrossCents, e.hash, s.previousHash, JSON.stringify(s), locationSeq, s.issuedAt);
  }
}

export type ReceiptPayload =
  | { kind: 'INVOICE' | 'DUPLICATE'; invoice: ReceiptInvoice; hash: string; tableNames: string[]; copyNo: number | null }
  | { kind: 'PROVISIONAL'; provisional: ProvisionalInput }
  | { kind: 'CASH_CLOSING'; closing: CashClosingInput }
  /** Gutscheinbon (Modul 3.6b); enthält den Code und liegt nur in der Druckwarteschlange der Bridge */
  | { kind: 'VOUCHER'; voucher: VoucherReceiptInput };

export interface ReceiptJob {
  id: string;
  kind: 'RECEIPT' | 'DRAWER';
  refId: string | null;
  printerId: string;
  locale: Locale;
  payload: ReceiptPayload | null;
}

/** Kassenbelege und Schubladenimpulse eines Befehls (PRT-013, PRT-014); Schublade zuerst */
export function planReceiptJobs(md: MasterDataSnapshot, state: LocationState, eventId: string, events: readonly DomainEvent[], db: Db): ReceiptJob[] {
  const f = md.finance;
  if (!f) return [];
  const locale = f.receiptLocale;
  const register = (id: string | null) => (id ? f.registers.find((r) => r.id === id) ?? null : null);
  const tableNames = (ids: readonly string[]) => ids.map((id) => md.tables.find((t) => t.id === id)?.name ?? id);
  const active = (printerId: string | null) => (printerId && md.printers.some((p) => p.id === printerId && p.active) ? printerId : null);
  const jobs: ReceiptJob[] = [];
  let i = 0;
  const kicked = new Set<string>();
  for (const e of events) {
    if (e.type !== 'drawer.kick' || kicked.has(e.registerId)) continue;
    kicked.add(e.registerId);
    const printerId = active(register(e.registerId)?.drawerPrinterId ?? null);
    if (printerId) jobs.push({ id: `${eventId}:${++i}:drawer`, kind: 'DRAWER', refId: e.registerId, printerId, locale, payload: null });
  }
  for (const e of events) {
    if (e.type !== 'receipt.print') continue;
    const printerId = active(register(e.registerId)?.receiptPrinterId ?? null);
    if (!printerId) continue; // keine Kasse am Gerät: Beleg bleibt im Archiv, Druck per Duplikat
    let payload: ReceiptPayload | null = null;
    let jobLocale = locale;
    if (e.kind === 'INVOICE' || e.kind === 'DUPLICATE') {
      const issued = events.find((x) => x.type === 'invoice.issued' && x.invoice.invoiceId === e.invoiceId);
      const inv = issued?.type === 'invoice.issued' ? { snapshot: issued.invoice, hash: issued.hash } : e.invoiceId ? loadInvoice(db, e.invoiceId) : null;
      // Sprache des Belegs (I18N-007): der Bon erscheint in der beim Ausstellen gewählten Sprache
      if (inv && isReceiptLocale(inv.snapshot.locale)) jobLocale = inv.snapshot.locale;
      if (inv) payload = { kind: e.kind, invoice: inv.snapshot, hash: inv.hash, tableNames: tableNames(inv.snapshot.order?.tableIds ?? []), copyNo: e.kind === 'DUPLICATE' ? e.copyNo ?? null : null };
    } else if (e.kind === 'PROVISIONAL' && e.provisional) {
      const p = e.provisional;
      payload = { kind: 'PROVISIONAL', provisional: { orderNumber: p.orderNumber, tableNames: tableNames(p.tableIds), count: p.count, totalCents: p.totalCents, openCents: p.openCents, lines: p.lines, at: p.at, issuer: f.issuer } };
    } else if (e.kind === 'CASH_CLOSING' && e.cashSessionId) {
      const s = state.register?.cashSessions[e.cashSessionId];
      const closed = events.find((x) => x.type === 'cash.changed' && x.cashSessionId === e.cashSessionId && x.status === 'CLOSED');
      if (s?.closing && s.closedAt && closed?.type === 'cash.changed') {
        payload = { kind: 'CASH_CLOSING', closing: { registerName: register(s.registerId)?.name ?? s.registerId, openedAt: s.openedAt, closedAt: s.closedAt, totals: closed.totals, countedCents: s.closing.countedCents, differenceCents: s.closing.differenceCents } };
      }
    }
    if (payload) jobs.push({ id: `${eventId}:${++i}:receipt`, kind: 'RECEIPT', refId: e.invoiceId ?? e.cashSessionId ?? e.orderId, printerId, locale: jobLocale, payload });
  }
  return jobs;
}
