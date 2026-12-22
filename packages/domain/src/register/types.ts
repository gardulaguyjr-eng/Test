import type { BillPart } from '../billing/split.js';
import type { InvoiceSnapshot, InvoiceType, PartySnapshot } from '../billing/invoice.js';
import type { InvoiceRules } from '../billing/party-fields.js';

/** Sprachen der Kundenbelege (I18N-007) */
export const RECEIPT_LOCALES = ['fr', 'de', 'en'] as const;
export type ReceiptLocale = (typeof RECEIPT_LOCALES)[number];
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
  /** nur integrierte Karte (Modul 3.5): Terminal und Referenz des Anbieters */
  terminalId?: string | null;
  providerPaymentId?: string | null;
  /** nur Gutschein (Modul 3.6b): Gutschein und Stand der Rückbuchung nach Storno vor Ausstellung */
  voucherId?: string | null;
  voucherReversal?: 'PENDING' | 'DONE' | null;
  /** nur Anzahlung (Modul 3.7): Anzahlung und Stand der Rückbuchung nach Storno vor Ausstellung */
  depositId?: string | null;
  depositReversal?: 'PENDING' | 'DONE' | null;
}

/**
 * Erstattung auf Karte (PAY-011): entsteht mit der Gutschrift, Geld fließt über den Anbieter. Der Status
 * kommt wie bei Zahlungen nur von der Bridge (`payment.card.status`).
 */
export interface CardRefund {
  refundId: string;
  originalPaymentId: string;
  creditNoteId: string;
  amountCents: number;
  status: PaymentStatus;
  providerRefundId: string | null;
  at: string;
  by: string;
}

/**
 * Gutscheinverkauf an der Kasse (Modul 3.6b): je verkaufter Einheit ein Auftrag an die Cloud.
 * Wert = bezahlter Betrag der Einheit (nach Rabatten); Mehrzweckgutschein, Steuer erst bei Einlösung.
 */
export interface VoucherSale {
  /** Beleg:Position:Einheit; Idempotenzschlüssel der Ausgabe in der Cloud */
  saleKey: string;
  invoiceId: string;
  lineId: string;
  unit: number;
  amountCents: number;
  /** frei wählbarer Wert (offener Artikel) oder fester Wert */
  kind: 'FIXED' | 'OPEN';
  status: 'PENDING' | 'ISSUED';
  /** Kasse des Verkaufs: Drucker des Gutscheinbons */
  registerId: string | null;
  voucherId: string | null;
  codeLast4: string | null;
  validUntil: string | null;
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
  /** Erstattungen auf Karte (Modul 3.5); fehlt in älteren Zuständen */
  cardRefunds?: Record<string, CardRefund>;
  /** Gutscheinverkäufe (Modul 3.6b); fehlt in älteren Zuständen */
  voucherSales?: Record<string, VoucherSale>;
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
  /** Pflichtangaben der Belegvorlage (INV-006, PRT-015); ohne Angabe gilt DEFAULT_INVOICE_RULES */
  invoiceRules?: InvoiceRules;
  sequences: Record<InvoiceType, SequenceRef>;
  tableAfterClose: 'CLEANING' | 'FREE';
  /** bei Gutschrift und Duplikat: das Original aus der Belegablage, mit Prüfwert verglichen */
  original?: InvoiceSnapshot;
  previousCredits?: InvoiceSnapshot[];
  /** Kartenzahlung starten: Terminal der Kasse (PAY-014) */
  card?: { terminalId: string };
  /** Ergebnis beim Anbieter, nur von der Bridge (PAY-005, PAY-008) */
  cardStatus?: CardStatusFact;
  /** Einlösung in der Cloud bestätigt, nur von der Bridge (VOU-005, DEC-064); nie der Code */
  voucher?: VoucherRedemptionFact;
  /** Gutschein in der Cloud ausgegeben, nur von der Bridge (Modul 3.6b) */
  voucherIssue?: { voucherId: string; codeLast4: string; validUntil: string };
  /** Verrechnung einer Anzahlung in der Cloud bestätigt, nur von der Bridge (DEP-005, DEC-064) */
  deposit?: DepositApplicationFact;
}

export interface DepositApplicationFact {
  depositId: string;
  reference: string;
  amountCents: number;
  balanceAfterCents: number;
}

export interface VoucherRedemptionFact {
  voucherId: string;
  codeLast4: string;
  amountCents: number;
  balanceAfterCents: number;
}

export type CardStatusSource = 'BRIDGE' | 'WEBHOOK' | 'POLL' | 'MANUAL';
export interface CardStatusFact {
  status: PaymentStatus;
  source: CardStatusSource;
  providerPaymentId: string | null;
  /** am Terminal gegebenes Trinkgeld, falls der Anbieter es meldet (PAY-010) */
  tipCents: number | null;
  /** Belegnummer des Terminals o. Ä.; nie Kartendaten (PAY-001) */
  reference: string | null;
  /** Ablehnungsgrund des Anbieters als Code */
  failureCode: string | null;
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
  /** locale: Sprache des Kundenbelegs (I18N-007); ohne Angabe die Belegsprache des Standorts */
  | { type: 'bill.issue'; billId: string; invoiceId: string; customer: PartySnapshot | null; locale?: ReceiptLocale }
  | { type: 'payment.add'; billId: string; paymentId: string; method: 'CASH' | 'CARD_MANUAL' | 'EXTERNAL'; amountCents: number; givenCents: number | null; tipCents: number; reference: string | null }
  | { type: 'payment.void'; paymentId: string; reason: string }
  /** integrierte Kartenzahlung starten (PAY-002, PAY-006); nur online (PAY-015) */
  | { type: 'payment.card.start'; billId: string; paymentId: string; amountCents: number; tipCents: number }
  /** Ergebnis beim Anbieter übernehmen (Zahlung oder Kartenerstattung); nur von der Bridge */
  | { type: 'payment.card.status'; paymentId: string }
  /** Gutschein eingelöst (in der Cloud bereits gebucht); nur von der Bridge (VOU-005) */
  | { type: 'payment.voucher'; billId: string; paymentId: string; amountCents: number }
  /** Rückbuchung einer stornierten Gutscheinzahlung in der Cloud bestätigt; nur von der Bridge */
  | { type: 'payment.voucher.reversed'; paymentId: string }
  | { type: 'payment.deposit'; billId: string; paymentId: string; amountCents: number }
  | { type: 'payment.deposit.reversed'; paymentId: string }
  /** Gutschein aus einem Verkauf in der Cloud ausgegeben; nur von der Bridge (Modul 3.6b) */
  | { type: 'voucher.issued'; saleKey: string }
  | { type: 'order.close'; orderId: string }
  | { type: 'invoice.credit'; originalInvoiceId: string; invoiceId: string; selection: CreditCommandSelection; reason: string; refund: CreditRefund | null }
  | { type: 'invoice.duplicate'; invoiceId: string }
  | { type: 'cash.open'; cashSessionId: string; openingFloatCents: number }
  | { type: 'cash.movement'; movementId: string; movementType: ManualMovementType; amountCents: number; reason: string | null }
  | { type: 'cash.close'; cashSessionId: string; counts: Record<string, number>; reason: string | null };

export type CreditRefund =
  | { paymentId: string; method: 'CASH' | 'EXTERNAL' }
  /** auf die Karte der Originalzahlung, über den Anbieter (PAY-011) */
  | { paymentId: string; method: 'CARD'; originalPaymentId: string };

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
  | { type: 'cash.changed'; cashSessionId: string; totals: CashTotals; status: 'OPEN' | 'CLOSED' }
  /** Kartenzahlung oder -erstattung braucht eine Aktion der Bridge beim Anbieter (Modul 3.5) */
  | { type: 'card.changed'; kind: 'PAYMENT' | 'REFUND'; paymentId: string; status: PaymentStatus }
  /** Gutscheinzahlung storniert: die Bridge bucht den Betrag in der Cloud zurück (Modul 3.6b) */
  | { type: 'voucher.reverse'; paymentId: string; voucherId: string }
  | { type: 'deposit.reverse'; paymentId: string; depositId: string }
  /** Gutschein verkauft: die Bridge lässt ihn in der Cloud ausgeben und druckt ihn (Modul 3.6b) */
  | { type: 'voucher.sale'; saleKey: string };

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
