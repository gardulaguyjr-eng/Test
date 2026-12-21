import type { InvoiceSnapshot } from '../billing/invoice.js';
import { lineGross } from '../order/machine.js';
import type { Order } from '../order/types.js';
import type { TaxSummaryRow } from '../tax.js';
import type { PaymentMethod } from './payment.js';

/**
 * Inhalt von X- und Z-Bericht (CASH-008, CASH-012). Reine Berechnung aus unveränderten Grunddaten
 * (RPT-009): Belege und Gutschriften des Geschäftstags, Erstattungen, Stornos vor Belegausgabe,
 * Kassensitzungen. Schulungsbelege zählen nie (INV-017). Nummer, Snapshot und Hash setzt die Bridge.
 */
export interface VoidStats {
  /** stornierte bzw. retournierte Einheiten vor Belegausgabe */
  voidedUnits: number;
  voidedCents: number;
  returnedUnits: number;
  returnedCents: number;
}

/** Stornos und Retouren aus den Bestellungen (Betrag zum Positionspreis vor Rabatt) */
export function voidStats(orders: readonly Order[]): VoidStats {
  const v: VoidStats = { voidedUnits: 0, voidedCents: 0, returnedUnits: 0, returnedCents: 0 };
  for (const o of orders) {
    for (const l of o.lines) {
      if (l.voidedQuantity > 0) {
        v.voidedUnits += l.voidedQuantity;
        v.voidedCents += lineGross(l, l.voidedQuantity);
      }
      if (l.returnedQuantity > 0) {
        v.returnedUnits += l.returnedQuantity;
        v.returnedCents += lineGross(l, l.returnedQuantity);
      }
    }
  }
  return v;
}

export interface RefundRecord {
  method: PaymentMethod;
  amountCents: number;
}

export interface SessionResult {
  cashSessionId: string;
  registerId: string;
  expectedCents: number;
  countedCents: number;
  differenceCents: number;
}

export interface NumberRange {
  sequenceId: string;
  first: string;
  last: string;
  count: number;
}

export interface MethodTotal {
  method: PaymentMethod;
  count: number;
  amountCents: number;
  tipCents: number;
}

export interface DayReport {
  businessDate: string;
  locationId: string;
  invoiceCount: number;
  creditNoteCount: number;
  numberRanges: NumberRange[];
  /** Umsatz je Satz: Belege minus Gutschriften */
  taxSummary: TaxSummaryRow[];
  grossSalesCents: number;
  creditNotesCents: number;
  netSalesCents: number;
  discountCents: number;
  payments: MethodTotal[];
  refunds: { method: PaymentMethod; count: number; amountCents: number }[];
  tipCents: number;
  voids: VoidStats;
  sessions: SessionResult[];
  cashDifferenceCents: number;
  guestCount: number;
  ordersWithInvoice: number;
}

function addRows(target: Map<number, TaxSummaryRow>, rows: readonly TaxSummaryRow[]) {
  for (const r of rows) {
    const t = target.get(r.rateBp) ?? { rateBp: r.rateBp, grossCents: 0, netCents: 0, taxCents: 0 };
    t.grossCents += r.grossCents;
    t.netCents += r.netCents;
    t.taxCents += r.taxCents;
    target.set(r.rateBp, t);
  }
}

export interface DayReportInput {
  businessDate: string;
  locationId: string;
  invoices: readonly InvoiceSnapshot[];
  refunds: readonly RefundRecord[];
  voids: VoidStats;
  sessions: readonly SessionResult[];
}

export function dayReport(input: DayReportInput): DayReport {
  const real = input.invoices.filter((i) => !i.training && i.businessDate === input.businessDate && i.locationId === input.locationId);
  const sorted = [...real].sort((a, b) => (a.sequenceId ?? '').localeCompare(b.sequenceId ?? '') || (a.sequenceNo ?? 0) - (b.sequenceNo ?? 0));
  const tax = new Map<number, TaxSummaryRow>();
  const ranges = new Map<string, NumberRange>();
  const methods = new Map<PaymentMethod, MethodTotal>();
  const guestsByOrder = new Map<string, number>();
  let gross = 0;
  let credits = 0;
  let discount = 0;
  let tips = 0;
  let invoiceCount = 0;
  let creditCount = 0;
  for (const inv of sorted) {
    addRows(tax, inv.taxSummary);
    discount += inv.lines.reduce((s, l) => s + l.discountCents, 0);
    if (inv.type === 'CREDIT_NOTE') {
      creditCount++;
      credits += -inv.totalGrossCents;
    } else {
      invoiceCount++;
      gross += inv.totalGrossCents;
      if (inv.order && !guestsByOrder.has(inv.order.orderId)) guestsByOrder.set(inv.order.orderId, inv.order.guestCount ?? 0);
    }
    if (inv.sequenceId && inv.number) {
      const r = ranges.get(inv.sequenceId);
      if (r) {
        r.last = inv.number;
        r.count++;
      } else ranges.set(inv.sequenceId, { sequenceId: inv.sequenceId, first: inv.number, last: inv.number, count: 1 });
    }
    for (const p of inv.payments) {
      const m = methods.get(p.method as PaymentMethod) ?? { method: p.method as PaymentMethod, count: 0, amountCents: 0, tipCents: 0 };
      m.count++;
      m.amountCents += p.amountCents;
      m.tipCents += p.tipCents;
      methods.set(m.method, m);
      tips += p.tipCents;
    }
  }
  const refunds = new Map<PaymentMethod, { method: PaymentMethod; count: number; amountCents: number }>();
  for (const r of input.refunds) {
    const t = refunds.get(r.method) ?? { method: r.method, count: 0, amountCents: 0 };
    t.count++;
    t.amountCents += r.amountCents;
    refunds.set(r.method, t);
  }
  const byKey = <T>(m: Map<string, T>) => [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  return {
    businessDate: input.businessDate,
    locationId: input.locationId,
    invoiceCount,
    creditNoteCount: creditCount,
    numberRanges: byKey(ranges),
    taxSummary: [...tax.values()].sort((a, b) => a.rateBp - b.rateBp),
    grossSalesCents: gross,
    creditNotesCents: credits,
    netSalesCents: gross - credits,
    discountCents: discount,
    payments: byKey(methods as Map<string, MethodTotal>),
    refunds: byKey(refunds as Map<string, { method: PaymentMethod; count: number; amountCents: number }>),
    tipCents: tips,
    voids: { ...input.voids },
    sessions: [...input.sessions].sort((a, b) => a.cashSessionId.localeCompare(b.cashSessionId)),
    cashDifferenceCents: input.sessions.reduce((s, x) => s + x.differenceCents, 0),
    guestCount: [...guestsByOrder.values()].reduce((a, b) => a + b, 0),
    ordersWithInvoice: guestsByOrder.size,
  };
}
