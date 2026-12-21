import { summarizeTaxes, DomainError, type SaleContext, type TaxRoundingMode, type TaxSummaryRow } from '../tax.js';
import type { ServiceType } from '../order/types.js';
import { fraction, type Fraction } from './fraction.js';
import {
  billAmount,
  billingProgress,
  billItems,
  billRemaining,
  type BillableLine,
  type BillPart,
  type LineSelection,
} from './split.js';

/**
 * Beleg-Snapshot (INV-002, INV-009, DB-013, TAX-006, TAX-010): alles, was gedruckt, archiviert und
 * gehasht wird. Spätere Änderungen an Artikeln, Steuersätzen oder Firmendaten ändern ihn nie.
 * Sichtbare Texte (Kennzeichnungen, Überschriften) stehen nicht hier, sondern in den Übersetzungen;
 * der Snapshot enthält nur Daten und Schlüssel.
 */
export const INVOICE_SCHEMA_VERSION = 1 as const;

export type InvoiceType = 'RECEIPT' | 'INVOICE' | 'CREDIT_NOTE';

export interface InvoiceTax {
  taxClassId: string;
  rateBp: number;
  grossCents: number;
}

export interface InvoiceLine {
  /** Position der Bestellung; bei Teilung nach Betrag `null` */
  lineId: string | null;
  kind: 'ITEM' | 'SHARE';
  name: string | null;
  details: string[];
  /** Menge der Position × Anteil, als Bruch (z. B. 1/2 Einheit) */
  quantity: Fraction;
  /** Anteil an der Position bzw. am Original (Gutschrift) */
  fraction: Fraction;
  unitPriceCents: number | null;
  grossBeforeDiscountCents: number;
  discountCents: number;
  grossCents: number;
  taxes: InvoiceTax[];
}

export interface PartySnapshot {
  name: string;
  addressLines: string[];
  vatNumber: string | null;
  /** weitere Pflichtangaben (z. B. RCS-Nummer), Schlüssel aus der Belegvorlage (Q-LEG-02, Q-LEG-11) */
  extra: Record<string, string>;
}

export interface InvoicePayment {
  paymentId: string;
  method: string;
  amountCents: number;
  tipCents: number;
  reference: string | null;
}

export interface InvoiceSnapshot {
  schemaVersion: typeof INVOICE_SCHEMA_VERSION;
  invoiceId: string;
  type: InvoiceType;
  /** Belegnummer mit Präfix; im Schulungsmodus `null` (INV-017) */
  number: string | null;
  sequenceId: string | null;
  sequenceNo: number | null;
  training: boolean;
  tenantId: string;
  locationId: string;
  businessDate: string;
  issuedAt: string;
  issuedBy: string;
  deviceId: string | null;
  locale: string;
  order: { orderId: string; number: number; serviceType: ServiceType; tableIds: string[]; guestCount: number | null } | null;
  saleContext: SaleContext;
  splitMode: 'ITEMS' | 'AMOUNT';
  /** Teilbeleg i von n bei gleichmäßiger Teilung */
  splitPart: { index: number; of: number } | null;
  corrects: { invoiceId: string; number: string | null } | null;
  issuer: PartySnapshot;
  customer: PartySnapshot | null;
  lines: InvoiceLine[];
  taxRounding: TaxRoundingMode;
  taxSummary: TaxSummaryRow[];
  totalGrossCents: number;
  totalNetCents: number;
  totalTaxCents: number;
  payments: InvoicePayment[];
  tipCents: number;
  /** Hash des vorigen Belegs desselben Nummernkreises (Kette, INV-009) */
  previousHash: string | null;
}

export type RateResolver = (taxClassId: string) => number;

export const saleContextOf = (serviceType: ServiceType): SaleContext => (serviceType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINE_IN');

function taxesOf(shares: readonly { taxClassId: string; grossCents: number }[], rate: RateResolver, sign: 1 | -1): InvoiceTax[] {
  return shares.map((s) => ({ taxClassId: s.taxClassId, rateBp: rate(s.taxClassId), grossCents: sign * s.grossCents }));
}

function mulFraction(qty: number, f: Fraction): Fraction {
  return fraction(qty * f.num, f.den);
}

/** Belegzeilen aus einem Teilbeleg der Bestellung */
export function invoiceLinesFromPart(lines: readonly BillableLine[], part: BillPart, rate: RateResolver): InvoiceLine[] {
  if (part.mode === 'AMOUNT') {
    return [
      {
        lineId: null,
        kind: 'SHARE',
        name: null,
        details: [],
        quantity: fraction(1),
        fraction: fraction(1),
        unitPriceCents: null,
        grossBeforeDiscountCents: part.grossCents,
        discountCents: 0,
        grossCents: part.grossCents,
        taxes: taxesOf(part.shares, rate, 1),
      },
    ];
  }
  return part.lines.map((p) => {
    const l = lines.find((x) => x.lineId === p.lineId)!;
    return {
      lineId: p.lineId,
      kind: 'ITEM',
      name: l.name,
      details: [...l.details],
      quantity: mulFraction(l.quantity, p.fraction),
      fraction: p.fraction,
      unitPriceCents: l.unitPriceCents,
      grossBeforeDiscountCents: p.grossBeforeDiscountCents,
      discountCents: p.discountCents,
      grossCents: p.grossCents,
      taxes: taxesOf(p.shares, rate, 1),
    };
  });
}

/** Summen und Steuerzusammenfassung eines Belegs (TAX-006) */
export function invoiceTotals(lines: readonly InvoiceLine[], mode: TaxRoundingMode) {
  const amounts = lines.flatMap((l) => l.taxes.map((t) => ({ grossCents: t.grossCents, rateBp: t.rateBp })));
  const taxSummary = summarizeTaxes(amounts, mode);
  const totalGrossCents = lines.reduce((s, l) => s + l.grossCents, 0);
  const sumGross = taxSummary.reduce((s, r) => s + r.grossCents, 0);
  if (sumGross !== totalGrossCents) throw new DomainError('SPLIT_INVALID', 'tax summary does not match total');
  return {
    taxSummary,
    totalGrossCents,
    totalNetCents: taxSummary.reduce((s, r) => s + r.netCents, 0),
    totalTaxCents: taxSummary.reduce((s, r) => s + r.taxCents, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Gutschriften (INV-010, INV-011)
// ---------------------------------------------------------------------------------------------

/** Belegzeilen als abrechenbare Einheiten, damit Teilgutschriften dieselbe exakte Teilung nutzen */
function creditableLines(original: InvoiceSnapshot): BillableLine[] {
  return original.lines.map((l, i) => ({
    lineId: String(i),
    name: l.name ?? '',
    seat: null,
    quantity: 1,
    unitPriceCents: l.unitPriceCents ?? l.grossCents,
    grossBeforeDiscountCents: l.grossBeforeDiscountCents,
    discountCents: l.discountCents,
    grossCents: l.grossCents,
    shares: l.taxes.map((t) => ({ taxClassId: t.taxClassId, grossCents: t.grossCents })),
    details: l.details,
  }));
}

/** Bereits gutgeschriebene Anteile als Teilbelege (positiv), Grundlage für weitere Teilgutschriften */
function creditedParts(credits: readonly InvoiceSnapshot[]): BillPart[] {
  return credits.map((c) =>
    c.splitMode === 'AMOUNT'
      ? { mode: 'AMOUNT', grossCents: -c.totalGrossCents, shares: c.lines.flatMap((l) => l.taxes.map((t) => ({ taxClassId: t.taxClassId, grossCents: -t.grossCents }))) }
      : {
          mode: 'ITEMS',
          lines: c.lines.map((l) => ({
            lineId: l.lineId!,
            fraction: l.fraction,
            grossBeforeDiscountCents: -l.grossBeforeDiscountCents,
            discountCents: -l.discountCents,
            grossCents: -l.grossCents,
            shares: l.taxes.map((t) => ({ taxClassId: t.taxClassId, grossCents: -t.grossCents })),
          })),
        },
  );
}

export type CreditSelection =
  | { kind: 'FULL' }
  /** Positionen des Originals (Index) mit optionalem Anteil */
  | { kind: 'LINES'; lines: { index: number; fraction?: Fraction }[] }
  | { kind: 'AMOUNT'; amountCents: number };

/**
 * Zeilen einer Gutschrift: negativ, mit den Steuersätzen des Originals (TAX-010). Die Summe aller
 * Gutschriften zu einem Beleg übersteigt ihn nie; bei einer Teilgutschrift nach Betrag folgen nur
 * weitere nach Betrag.
 */
export function creditNoteLines(original: InvoiceSnapshot, previousCredits: readonly InvoiceSnapshot[], selection: CreditSelection): { lines: InvoiceLine[]; splitMode: 'ITEMS' | 'AMOUNT' } {
  if (original.type === 'CREDIT_NOTE') throw new DomainError('SPLIT_INVALID', 'a credit note cannot be credited');
  const pool = creditableLines(original);
  const progress = billingProgress(creditedParts(previousCredits));
  const part =
    selection.kind === 'FULL'
      ? billRemaining(pool, progress)
      : selection.kind === 'AMOUNT'
        ? billAmount(pool, progress, selection.amountCents)
        : billItems(pool, progress, selection.lines.map((l): LineSelection => ({ lineId: String(l.index), ...(l.fraction ? { fraction: l.fraction } : {}) })));
  const rates = new Map(original.lines.flatMap((l) => l.taxes.map((t) => [t.taxClassId, t.rateBp] as const)));
  const rate: RateResolver = (id) => rates.get(id)!;
  if (part.mode === 'AMOUNT') {
    const [line] = invoiceLinesFromPart(pool, part, rate);
    return { splitMode: 'AMOUNT', lines: [negate(line!)] };
  }
  return {
    splitMode: 'ITEMS',
    lines: part.lines.map((p) => {
      const src = original.lines[Number(p.lineId)]!;
      return negate({
        ...src,
        lineId: p.lineId,
        fraction: p.fraction,
        quantity: fraction(src.quantity.num * p.fraction.num, src.quantity.den * p.fraction.den),
        grossBeforeDiscountCents: p.grossBeforeDiscountCents,
        discountCents: p.discountCents,
        grossCents: p.grossCents,
        taxes: p.shares.map((s) => ({ taxClassId: s.taxClassId, rateBp: rate(s.taxClassId), grossCents: s.grossCents })),
      });
    }),
  };
}

function negate(l: InvoiceLine): InvoiceLine {
  return {
    ...l,
    grossBeforeDiscountCents: -l.grossBeforeDiscountCents,
    discountCents: -l.discountCents,
    grossCents: -l.grossCents,
    taxes: l.taxes.map((t) => ({ ...t, grossCents: -t.grossCents })),
  };
}

/** Noch nicht gutgeschriebener Betrag eines Belegs */
export function creditableCents(original: InvoiceSnapshot, previousCredits: readonly InvoiceSnapshot[]): number {
  return original.totalGrossCents + previousCredits.reduce((s, c) => s + c.totalGrossCents, 0);
}
