import type { BillPart } from '../billing/split.js';
import type { InvoiceSnapshot, InvoiceType, PartySnapshot } from '../billing/invoice.js';
import type { CashClosing, CashMovement, CashMovementType, CashTotals } from '../finance/cash.js';
import type { PaymentMethod, PaymentStatus } from '../finance/payment.js';
import type { Fraction } from '../billing/fraction.js';
import type { TaxRoundingMode } from '../tax.js';

/**
 * Kassenzustand der Bridge (Modul 3.3, DEC-064): Teilbelege, Zahlungen, Nummernkreise, Kassensitzungen.
 * Teil von `LocationState`, damit Bestellung und Abrechnung in einem Befehl konsistent bleiben.
 * Vollständige Belege liegen in der Datenbank der Bridge; der Zustand hält nur Index und Prüfwerte.
 */

export type BillStatus = 'OPEN' | 'ISSUED' | 'CANCELLED';

export interface Payment {
  paymentId: string;
  billId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountCents: number;
  tipCents: number;
  refundedCents: number;
  /** nur Bargeld: gegeben und Rückgeld */
  givenCents: number | null;
  changeCents: number;
  reference: string | null;
  cashSessionId: string | null;
  at: string;
  by: string;
}

export interface Bill {
  billId: string;
  orderId: string;
  status: BillStatus;
  part: BillPart;
  splitPart: { index: number; of: number } | null;
  payments: Payment[];
  invoiceId: string | null;
  openedBy: string;
  openedAt: string;
}

export interface InvoiceIndexEntry {
  invoiceId: string;
  type: InvoiceType;
  number: string | null;
  hash: string;
  orderId: string | null;
  totalGrossCents: number;
  /** Gutschriften zu diesem Beleg (IDs) */
  credits: string[];
  /** Anzahl gedruckter Duplikate (Kennzeichnung „Duplikat Nr. n“, INV-009) */
  duplicates: number;
  businessDate: string;
  training: boolean;
}

export interface SequenceState {
  next: number;
  lastHash: string | null;
}

export interface CashSessionState {
  cashSessionId: string;
  registerId: string;
  status: 'OPEN' | 'CLOSED';
  openingFloatCents: number;
  openedBy: string;
  openedAt: string;
  businessDate: string;
  movements: CashMovement[];
  closedBy: string | null;
  closedAt: string | null;
  closing: CashClosing | null;
}

export interface RegisterState {
  bills: Record<string, Bill>;
  invoices: Record<string, InvoiceIndexEntry>;
  sequences: Record<string, SequenceState>;
  cashSessions: Record<string, CashSessionState>;
  /** offene Sitzung je Kasse (gemeinsame Kassenlade, CASH-002) */
  openSessionByRegister: Record<string, string>;
  /** Zähler der Zwischenrechnungen je Bestellung (Nachweis, PRT-013) */
  provisionalCount: Record<string, number>;
}

/** Belegart → Nummernkreis */
export interface SequenceRef {
  sequenceId: string;
  prefix: string;
}

/**
 * Von der Bridge in den Befehl geschriebene Fakten (Steuersätze, Geschäftstag, Aussteller, Nummernkreis …).
 * Damit ist das Nachspielen in der Cloud unabhängig von später geänderten Stammdaten (OFF-019).
 */
export interface FinanceStamp {
  tenantId: string;
  businessDate: string;
  registerId: string | null;
  training: boolean;
  locale: string;
  taxRounding: TaxRoundingMode;
  /** Steuerklasse → Satz in Basispunkten, gültig am Geschäftstag (TAX-002) */
  rates: Record<string, number>;
  issuer: PartySnapshot;
  sequences: Record<InvoiceType, SequenceRef>;
  tableAfterClose: 'CLEANING' | 'FREE';
  /** bei Gutschrift und Duplikat: das Original aus der Belegablage, mit Prüfwert verglichen */
  original?: InvoiceSnapshot;
  previousCredits?: InvoiceSnapshot[];
}

export type BillSplit =
  | { kind: 'ALL' }
  | { kind: 'ITEMS'; lines: { lineId: string; fraction?: Fraction }[] }
  | { kind: 'SEAT'; seat: number }
  | { kind: 'AMOUNT'; amountCents: number }
  | { kind: 'EQUAL'; index: number; of: number };

export type ManualMovementType = Exclude<CashMovementType, 'SALE' | 'REFUND'>;

export type RegisterCommand =
  | { type: 'bill.open'; orderId: string; billId: string; split: BillSplit }
  | { type: 'bill.cancel'; billId: string; reason: string }
  | { type: 'bill.provisional'; orderId: string }
  | { type: 'bill.issue'; billId: string; invoiceId: string; customer: PartySnapshot | null }
  | { type: 'payment.add'; billId: string; paymentId: string; method: 'CASH' | 'CARD_MANUAL' | 'EXTERNAL'; amountCents: number; givenCents: number | null; tipCents: number; reference: string | null }
  | { type: 'payment.void'; paymentId: string; reason: string }
  | { type: 'order.close'; orderId: string }
  | { type: 'invoice.credit'; originalInvoiceId: string; invoiceId: string; selection: CreditCommandSelection; reason: string; refund: { paymentId: string; method: 'CASH' | 'EXTERNAL' } | null }
  | { type: 'invoice.duplicate'; invoiceId: string }
  | { type: 'cash.open'; cashSessionId: string; openingFloatCents: number }
  | { type: 'cash.movement'; movementId: string; movementType: ManualMovementType; amountCents: number; reason: string | null }
  | { type: 'cash.close'; cashSessionId: string; counts: Record<string, number>; reason: string | null };

export type CreditCommandSelection =
  | { kind: 'FULL' }
  | { kind: 'LINES'; lines: { index: number; fraction?: Fraction }[] }
  | { kind: 'AMOUNT'; amountCents: number };

export type ReceiptKind = 'INVOICE' | 'PROVISIONAL' | 'DUPLICATE' | 'CASH_CLOSING';

export type RegisterEvent =
  | { type: 'bill.changed'; billId: string; orderId: string; status: BillStatus }
  | { type: 'invoice.issued'; invoice: InvoiceSnapshot; hash: string }
  | { type: 'receipt.print'; kind: ReceiptKind; registerId: string | null; invoiceId: string | null; orderId: string | null; provisional?: ProvisionalReceipt; cashSessionId?: string; copyNo?: number }
  | { type: 'drawer.kick'; registerId: string }
  | { type: 'cash.changed'; cashSessionId: string; totals: CashTotals; status: 'OPEN' | 'CLOSED' };

/** Zwischenrechnung: nicht nummeriert, deutlich gekennzeichnet (PRT-013) */
export interface ProvisionalReceipt {
  orderId: string;
  orderNumber: number;
  tableIds: string[];
  count: number;
  totalCents: number;
  openCents: number;
  lines: { name: string; quantity: number; grossCents: number }[];
  at: string;
}
