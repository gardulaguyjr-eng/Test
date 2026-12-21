/**
 * @boho/receipt-engine – Fassade der Beleglogik (INV-001…003, INV-009…011, TAX-006, TAX-010).
 * Die Regeln liegen einmalig in `@boho/domain` (ARC-009, DEC-004), damit Kasse, Bridge und Cloud
 * identisch rechnen. Das Drucklayout der Belege steht in `@boho/printing`.
 */
export {
  billableLines,
  billAmount,
  billingProgress,
  billItems,
  billRemaining,
  billSeat,
  canonicalJson,
  creditableCents,
  creditNoteLines,
  equalSplitAmounts,
  fraction,
  INVOICE_SCHEMA_VERSION,
  invoiceLinesFromPart,
  invoiceTotals,
  partGrossCents,
  remainingCents,
  remainingFraction,
  remainingShares,
  saleContextOf,
} from '@boho/domain';
export type {
  BillableLine,
  BilledLinePart,
  BillingProgress,
  BillPart,
  CreditSelection,
  Fraction,
  InvoiceLine,
  InvoicePayment,
  InvoiceSnapshot,
  InvoiceTax,
  InvoiceType,
  LineSelection,
  PartySnapshot,
  RateResolver,
  TaxShare,
} from '@boho/domain';
