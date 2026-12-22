import { z } from 'zod';
import { ORDER_SCHEMA_VERSION, PARTY_FIELD_PATTERN, RECEIPT_LOCALES, type Command, type CommandEnvelope, type PartyField } from '@boho/domain';
import { allergenKeySchema } from './catalog.js';
import { uuidSchema } from './common.js';

/**
 * Bestellbefehle (OFF-003, OFF-021): Schema für alles, was Kasse → Bridge → Cloud überträgt.
 * Die fachlichen Regeln (Mengen, Zustände, Rechte) prüft zusätzlich `applyCommand` in `@boho/domain`.
 * Unbekannte Felder werden abgelehnt (strictObject), damit kein Gerät stillschweigend Daten verliert.
 */
const MAX_TEXT = 200;
const text = z.string().trim().min(1).max(MAX_TEXT);
const optText = text.nullable();
const reason = z.string().trim().min(1).max(MAX_TEXT);
const qty = z.int().min(1).max(999);
const cents = z.int().min(-1_000_000_00).max(1_000_000_00);
const nonNegCents = z.int().min(0).max(1_000_000_00);
const seat = z.int().min(1).max(99).nullable();
const ids = (max: number) => z.array(uuidSchema).min(1).max(max);
const timestamp = z.iso.datetime({ offset: true });

export const discountSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('PERCENT'), bp: z.int().min(1).max(10_000) }),
  z.strictObject({ kind: z.literal('AMOUNT'), cents: z.int().min(1).max(1_000_000_00) }),
]);

export const modifierSnapshotSchema = z.strictObject({
  optionId: uuidSchema,
  groupId: uuidSchema,
  name: text,
  kitchenName: text,
  priceDeltaCents: cents,
  quantity: z.int().min(1).max(99),
  allergenKeys: z.array(allergenKeySchema).max(14),
});

export const productSnapshotSchema = z.strictObject({
  productId: uuidSchema.nullable(),
  variantId: uuidSchema.nullable(),
  sku: z.string().max(64).nullable(),
  name: text,
  kitchenName: text,
  taxClassId: uuidSchema,
  stationId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema).max(14),
  unitPriceCents: nonNegCents,
  priceListId: uuidSchema.nullable(),
  openItem: z.boolean(),
  manualPrice: z.boolean(),
  /** nur bei Menüs: Verfahren der Steueraufteilung (TAX-005); fehlt es, gilt der Standard (DEC-063) */
  menuTaxSplit: z.enum(['PROPORTIONAL_REFERENCE_PRICE', 'MENU_TAX_CLASS']).optional(),
  /** Gutscheinartikel (Modul 3.6b) */
  voucher: z.boolean().optional(),
});

export const componentSnapshotSchema = z.strictObject({
  productId: uuidSchema,
  variantId: uuidSchema.nullable(),
  name: text,
  kitchenName: text,
  taxClassId: uuidSchema,
  stationId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema).max(14),
  /** Einzelpreis des Bestandteils als Gewicht der Steueraufteilung (TAX-005) */
  referencePriceCents: nonNegCents.optional(),
});

const modifiers = z.array(modifierSnapshotSchema).max(50);

export const newLineSchema = z.strictObject({
  lineId: uuidSchema,
  product: productSnapshotSchema,
  quantity: qty,
  modifiers,
  note: optText,
  kitchenNote: optText,
  seat,
  courseId: uuidSchema.nullable(),
  hold: z.boolean(),
  components: z
    .array(
      z.strictObject({
        componentId: uuidSchema,
        slotId: uuidSchema,
        product: componentSnapshotSchema,
        surchargeCents: cents,
        modifiers,
        courseId: uuidSchema.nullable(),
      }),
    )
    .min(1)
    .max(20)
    .nullable(),
});

const order = { orderId: uuidSchema };

// ---------------------------------------------------------------------------------------------
// Kasse (Modul 3.3)
// ---------------------------------------------------------------------------------------------

export const fractionSchema = z.strictObject({ num: z.int().min(0).max(1_000_000_000), den: z.int().min(1).max(1_000_000) });

export const billSplitSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ALL') }),
  z.strictObject({ kind: z.literal('ITEMS'), lines: z.array(z.strictObject({ lineId: uuidSchema, fraction: fractionSchema.optional() })).min(1).max(200) }),
  z.strictObject({ kind: z.literal('SEAT'), seat: z.int().min(1).max(99) }),
  z.strictObject({ kind: z.literal('AMOUNT'), amountCents: z.int().min(1).max(1_000_000_00) }),
  z.strictObject({ kind: z.literal('EQUAL'), index: z.int().min(1).max(99), of: z.int().min(2).max(99) }),
]);

export const creditSelectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('FULL') }),
  z.strictObject({ kind: z.literal('LINES'), lines: z.array(z.strictObject({ index: z.int().min(0).max(999), fraction: fractionSchema.optional() })).min(1).max(200) }),
  z.strictObject({ kind: z.literal('AMOUNT'), amountCents: z.int().min(1).max(1_000_000_00) }),
]);

/** Aussteller bzw. Kunde auf dem Beleg (Pflichtangaben Q-LEG-02/11) */
export const partySnapshotSchema = z.strictObject({
  name: text,
  addressLines: z.array(text).max(6),
  vatNumber: z.string().trim().min(1).max(30).nullable(),
  extra: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/), z.string().max(MAX_TEXT)).refine((r) => Object.keys(r).length <= 10),
});

const taxRow = z.strictObject({ rateBp: z.int().min(0).max(10_000), grossCents: cents, netCents: cents, taxCents: cents });
const dateOnly = z.iso.date();

/** Beleg-Snapshot (INV-009); unverändert archiviert, Prüfwert über die kanonische Darstellung */
export const invoiceSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  invoiceId: uuidSchema,
  type: z.enum(['RECEIPT', 'INVOICE', 'CREDIT_NOTE']),
  number: z.string().min(1).max(40).nullable(),
  sequenceId: uuidSchema.nullable(),
  sequenceNo: z.int().min(1).nullable(),
  training: z.boolean(),
  tenantId: uuidSchema,
  locationId: uuidSchema,
  businessDate: dateOnly,
  issuedAt: timestamp,
  issuedBy: uuidSchema,
  deviceId: uuidSchema.nullable(),
  locale: z.string().min(2).max(10),
  order: z.strictObject({ orderId: uuidSchema, number: z.int().min(1), serviceType: z.enum(['TABLE', 'COUNTER', 'TAKEAWAY']), tableIds: z.array(uuidSchema).max(20), guestCount: z.int().min(1).max(500).nullable() }).nullable(),
  saleContext: z.enum(['DINE_IN', 'TAKEAWAY']),
  splitMode: z.enum(['ITEMS', 'AMOUNT']),
  splitPart: z.strictObject({ index: z.int().min(1).max(99), of: z.int().min(2).max(99) }).nullable(),
  corrects: z.strictObject({ invoiceId: uuidSchema, number: z.string().max(40).nullable() }).nullable(),
  issuer: partySnapshotSchema,
  customer: partySnapshotSchema.nullable(),
  lines: z.array(z.strictObject({
    lineId: z.string().min(1).max(40).nullable(),
    kind: z.enum(['ITEM', 'SHARE']),
    name: z.string().max(MAX_TEXT).nullable(),
    details: z.array(z.string().max(MAX_TEXT)).max(80),
    quantity: fractionSchema,
    fraction: fractionSchema,
    unitPriceCents: cents.nullable(),
    grossBeforeDiscountCents: cents,
    discountCents: cents,
    grossCents: cents,
    taxes: z.array(z.strictObject({ taxClassId: uuidSchema, rateBp: z.int().min(0).max(10_000), grossCents: cents })).max(20),
  })).max(500),
  taxRounding: z.enum(['PER_RATE', 'PER_LINE']),
  taxSummary: z.array(taxRow).max(20),
  totalGrossCents: cents,
  totalNetCents: cents,
  totalTaxCents: cents,
  payments: z.array(z.strictObject({ paymentId: uuidSchema, method: z.string().min(1).max(20), amountCents: cents, tipCents: cents, reference: z.string().max(100).nullable() })).max(50),
  tipCents: cents,
  previousHash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
});

const sequenceRef = z.strictObject({ sequenceId: uuidSchema, prefix: z.string().regex(/^[A-Z0-9-]{0,12}$/) });

/** Referenz eines Zahlungsanbieters (Terminal, Zahlung, Terminalbeleg); nie Kartendaten (PAY-001) */
export const providerRef = z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/);

/** Pflichtangaben der Belegvorlage (INV-006, PRT-015) */
export const partyFieldSchema = z.string().regex(PARTY_FIELD_PATTERN).transform((v) => v as PartyField);
export const invoiceRulesSchema = z.strictObject({
  issuer: z.array(partyFieldSchema).max(20),
  customer: z.array(partyFieldSchema).max(20),
});
export const receiptLocaleSchema = z.enum(RECEIPT_LOCALES);

/** Von der Bridge gesetzte Fakten eines Kassenbefehls (DEC-064); nie vom Gerät */
export const financeStampSchema = z.strictObject({
  tenantId: uuidSchema,
  businessDate: dateOnly,
  registerId: uuidSchema.nullable(),
  training: z.boolean(),
  locale: z.string().min(2).max(10),
  taxRounding: z.enum(['PER_RATE', 'PER_LINE']),
  rates: z.record(uuidSchema, z.int().min(0).max(10_000)),
  issuer: partySnapshotSchema,
  invoiceRules: invoiceRulesSchema.optional(),
  sequences: z.strictObject({ RECEIPT: sequenceRef, INVOICE: sequenceRef, CREDIT_NOTE: sequenceRef }),
  tableAfterClose: z.enum(['CLEANING', 'FREE']),
  original: invoiceSnapshotSchema.optional(),
  previousCredits: z.array(invoiceSnapshotSchema).max(50).optional(),
  card: z.strictObject({ terminalId: providerRef }).optional(),
  voucherIssue: z.strictObject({ voucherId: uuidSchema, codeLast4: z.string().length(4), validUntil: dateOnly }).optional(),
  cardStatus: z
    .strictObject({
      status: z.enum(['CREATED', 'PENDING', 'UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED']),
      source: z.enum(['BRIDGE', 'WEBHOOK', 'POLL', 'MANUAL']),
      providerPaymentId: providerRef.nullable(),
      tipCents: z.int().min(0).max(10_000_000).nullable(),
      reference: providerRef.nullable(),
      failureCode: z.string().regex(/^[A-Z0-9_]{1,40}$/).nullable(),
    })
    .optional(),
  voucher: z
    .strictObject({ voucherId: uuidSchema, codeLast4: z.string().regex(/^[A-Z0-9]{4}$/), amountCents: z.int().min(1).max(10_000_000), balanceAfterCents: z.int().min(0).max(100_000_000) })
    .optional(),
  deposit: z
    .strictObject({
      depositId: uuidSchema,
      reference: z.string().regex(/^AZ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/),
      amountCents: z.int().min(1).max(10_000_000),
      balanceAfterCents: z.int().min(0).max(100_000_000),
    })
    .optional(),
});
export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('order.open'),
    ...order,
    serviceType: z.enum(['TABLE', 'COUNTER', 'TAKEAWAY']),
    tableIds: z.array(uuidSchema).max(20),
    guestCount: z.int().min(1).max(500).nullable(),
    customerName: optText,
    pickupAt: timestamp.nullable(),
  }),
  z.strictObject({ type: z.literal('order.setGuests'), ...order, guestCount: z.int().min(1).max(500) }),
  z.strictObject({ type: z.literal('order.addLine'), ...order, line: newLineSchema }),
  z.strictObject({
    type: z.literal('order.updateLine'),
    ...order,
    lineId: uuidSchema,
    changes: z.strictObject({ quantity: qty.optional(), note: optText.optional(), kitchenNote: optText.optional(), seat: seat.optional(), courseId: uuidSchema.nullable().optional(), modifiers: modifiers.optional() }),
  }),
  z.strictObject({ type: z.literal('order.removeLine'), ...order, lineId: uuidSchema }),
  z.strictObject({ type: z.literal('order.holdLines'), ...order, lineIds: ids(200), held: z.boolean() }),
  z.strictObject({ type: z.literal('order.send'), ...order, sendId: uuidSchema, lineIds: ids(200).nullable() }),
  z.strictObject({ type: z.literal('order.fireCourse'), ...order, sendId: uuidSchema, courseId: uuidSchema }),
  z.strictObject({ type: z.literal('order.resend'), ...order, sendId: uuidSchema, ofSendId: uuidSchema }),
  z.strictObject({ type: z.literal('order.voidLine'), ...order, lineId: uuidSchema, quantity: qty, reason }),
  z.strictObject({ type: z.literal('order.returnLine'), ...order, lineId: uuidSchema, quantity: qty, reason }),
  z.strictObject({ type: z.literal('order.setLineDiscount'), ...order, lineId: uuidSchema, discount: discountSchema.nullable(), reason }),
  z.strictObject({ type: z.literal('order.setDiscount'), ...order, discount: discountSchema.nullable(), reason }),
  z.strictObject({ type: z.literal('order.setAllergyNote'), ...order, seat, note: optText }),
  z.strictObject({ type: z.literal('order.move'), ...order, toTableIds: ids(20) }),
  z.strictObject({ type: z.literal('order.moveLines'), ...order, lineIds: ids(200), toOrderId: uuidSchema }),
  z.strictObject({ type: z.literal('order.merge'), ...order, intoOrderId: uuidSchema }),
  z.strictObject({ type: z.literal('order.transfer'), ...order, toEmployeeId: uuidSchema }),
  z.strictObject({ type: z.literal('order.cancel'), ...order, reason }),
  z.strictObject({ type: z.literal('table.setStatus'), tableId: uuidSchema, status: z.enum(['FREE', 'CLEANING']) }),
  // Kasse (Modul 3.3)
  z.strictObject({ type: z.literal('bill.open'), ...order, billId: uuidSchema, split: billSplitSchema }),
  z.strictObject({ type: z.literal('bill.cancel'), billId: uuidSchema, reason }),
  z.strictObject({ type: z.literal('bill.provisional'), ...order }),
  z.strictObject({ type: z.literal('bill.issue'), billId: uuidSchema, invoiceId: uuidSchema, customer: partySnapshotSchema.nullable(), locale: receiptLocaleSchema.optional() }),
  z.strictObject({
    type: z.literal('payment.add'),
    billId: uuidSchema,
    paymentId: uuidSchema,
    method: z.enum(['CASH', 'CARD_MANUAL', 'EXTERNAL']),
    amountCents: nonNegCents,
    givenCents: nonNegCents.nullable(),
    tipCents: nonNegCents,
    reference: z.string().trim().min(1).max(100).nullable(),
  }),
  z.strictObject({ type: z.literal('payment.void'), paymentId: uuidSchema, reason }),
  z.strictObject({ type: z.literal('payment.card.start'), billId: uuidSchema, paymentId: uuidSchema, amountCents: nonNegCents, tipCents: nonNegCents }),
  z.strictObject({ type: z.literal('payment.card.status'), paymentId: uuidSchema }),
  z.strictObject({ type: z.literal('payment.voucher'), billId: uuidSchema, paymentId: uuidSchema, amountCents: nonNegCents }),
  z.strictObject({ type: z.literal('payment.voucher.reversed'), paymentId: uuidSchema }),
  z.strictObject({ type: z.literal('voucher.issued'), saleKey: z.string().min(10).max(120) }),
  z.strictObject({ type: z.literal('payment.deposit'), billId: uuidSchema, paymentId: uuidSchema, amountCents: nonNegCents }),
  z.strictObject({ type: z.literal('payment.deposit.reversed'), paymentId: uuidSchema }),
  z.strictObject({ type: z.literal('order.close'), ...order }),
  z.strictObject({
    type: z.literal('invoice.credit'),
    originalInvoiceId: uuidSchema,
    invoiceId: uuidSchema,
    selection: creditSelectionSchema,
    reason,
    refund: z
      .union([
        z.strictObject({ paymentId: uuidSchema, method: z.enum(['CASH', 'EXTERNAL']) }),
        z.strictObject({ paymentId: uuidSchema, method: z.literal('CARD'), originalPaymentId: uuidSchema }),
      ])
      .nullable(),
  }),
  z.strictObject({ type: z.literal('invoice.duplicate'), invoiceId: uuidSchema }),
  z.strictObject({ type: z.literal('cash.open'), cashSessionId: uuidSchema, openingFloatCents: nonNegCents }),
  z.strictObject({
    type: z.literal('cash.movement'),
    movementId: uuidSchema,
    movementType: z.enum(['PAY_IN', 'PAY_OUT', 'TIP_OUT', 'SAFE_DROP', 'DRAWER_OPEN_NO_SALE', 'CORRECTION']),
    amountCents: cents,
    reason: reason.nullable(),
  }),
  z.strictObject({ type: z.literal('cash.close'), cashSessionId: uuidSchema, counts: z.record(z.string().regex(/^[0-9]{1,6}$/), z.int().min(0).max(100_000)), reason: reason.nullable() }),
]);

export const commandEnvelopeSchema = z.strictObject({
  eventId: uuidSchema,
  schemaVersion: z.literal(ORDER_SCHEMA_VERSION),
  issuedAt: timestamp,
  deviceId: uuidSchema,
  actorId: uuidSchema,
  approvedBy: uuidSchema.nullable(),
  command: commandSchema,
});

/** Befehl mit Fakten der Bridge, wie er im Journal steht und in die Cloud übertragen wird (OFF-019) */
export const stampedEnvelopeSchema = commandEnvelopeSchema.extend({ stamp: financeStampSchema.optional() });

// Typprüfung Schema ↔ Domäne: Was das Schema durchlässt, versteht `applyCommand` (Schema darf strenger sein,
// z. B. Allergen-Schlüssel als Enum), und jeder Befehlstyp der Domäne hat ein Schema. Bricht beim Kompilieren.
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const parsedIsCommand: Command = {} as z.output<typeof commandSchema>;
const parsedIsEnvelope: CommandEnvelope = {} as z.output<typeof stampedEnvelopeSchema>;
const allTypesCovered: Equals<z.output<typeof commandSchema>['type'], Command['type']> = true;
void parsedIsCommand;
void parsedIsEnvelope;
void allTypesCovered;
