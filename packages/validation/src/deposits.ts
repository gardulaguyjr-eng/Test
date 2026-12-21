import { z } from 'zod';
import { isoDateSchema } from './catalog.js';
import { uuidSchema } from './common.js';

/**
 * Anzahlungen (Phase 3, Modul 3.7). Jede Wertänderung ist eine Buchung (DEP-008) mit
 * Idempotenzschlüssel; die Referenz (DEP-003) ist kein Geheimnis, sondern Verwendungszweck.
 */
const cents = z.int().min(1).max(10_000_000);
const reason = z.string().trim().min(3).max(500);
const shortText = z.string().trim().min(1).max(200);
export const depositReferenceSchema = z.string().regex(/^AZ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
/** Eingabe einer Referenz: Groß-/Kleinschreibung und Trennzeichen egal, der Dienst normalisiert */
export const depositReferenceInputSchema = z.string().min(8).max(20);

export const depositStatusSchema = z.enum(['AWAITING', 'OPEN', 'CLOSED', 'CANCELLED']);
export const depositEntryTypeSchema = z.enum(['RECEIVE', 'APPLY', 'REVERSE_APPLY', 'REFUND', 'CANCEL', 'FORFEIT']);
/** Manuell erfasste Zahlungswege in 3.7; Karte über den Anbieter folgt mit Phase 4 (K-77) */
export const depositMethodSchema = z.enum(['TRANSFER', 'EXTERNAL']);

export const depositDtoSchema = z.object({
  id: uuidSchema,
  reference: depositReferenceSchema,
  status: depositStatusSchema,
  requiredCents: z.int(),
  receivedCents: z.int(),
  appliedCents: z.int(),
  refundedCents: z.int(),
  balanceCents: z.int(),
  outstandingCents: z.int(),
  dueDate: isoDateSchema.nullable(),
  guestName: z.string(),
  locationId: uuidSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export const depositEntryDtoSchema = z.object({
  id: uuidSchema,
  type: depositEntryTypeSchema,
  amountCents: z.int(),
  method: z.string().nullable(),
  externalReference: z.string().nullable(),
  reason: z.string().nullable(),
  locationId: uuidSchema.nullable(),
  paymentId: uuidSchema.nullable(),
  at: z.iso.datetime(),
});
export const depositDetailDtoSchema = depositDtoSchema.extend({
  guestEmail: z.string().nullable(),
  note: z.string().nullable(),
  taxTreatment: z.enum(['ON_FINAL_INVOICE']),
  entries: z.array(depositEntryDtoSchema),
});
export const depositListSchema = z.object({ items: z.array(depositDtoSchema), nextBefore: z.iso.datetime().nullable() });
export const depositListQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.iso.datetime().optional(),
  status: depositStatusSchema.optional(),
});

export const depositCreateRequestSchema = z.strictObject({
  idempotencyKey: uuidSchema,
  requiredCents: cents,
  dueDate: isoDateSchema.nullable().default(null),
  guestName: shortText,
  guestEmail: z.email().max(254).nullable().default(null),
  note: z.string().trim().max(500).nullable().default(null),
  locationId: uuidSchema.nullable().default(null),
});
export const depositReceiveRequestSchema = z.strictObject({
  idempotencyKey: uuidSchema,
  amountCents: cents,
  method: depositMethodSchema,
  externalReference: z.string().trim().min(1).max(80).nullable().default(null),
  reason: reason.nullable().default(null),
});
export const depositRefundRequestSchema = z.strictObject({
  idempotencyKey: uuidSchema,
  amountCents: cents,
  method: depositMethodSchema,
  externalReference: z.string().trim().min(1).max(80).nullable().default(null),
  reason,
});
export const depositCancelRequestSchema = z.strictObject({ idempotencyKey: uuidSchema, reason });
export const depositPartyUpdateSchema = z.strictObject({
  guestName: shortText.optional(),
  guestEmail: z.email().max(254).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const depositLiabilityQuerySchema = z.strictObject({ date: isoDateSchema });
export const depositLiabilitySchema = z.object({
  asOfDate: isoDateSchema,
  openCount: z.int(),
  openCents: z.int(),
  awaitingCents: z.int(),
  taxTreatment: z.enum(['ON_FINAL_INVOICE']),
});

// ---------------------------------------------------------------- Verrechnung über die Bridge
/** Nachschlagen vor der Verrechnung: die Kasse zeigt den Namen zur Bestätigung */
export const syncDepositLookupRequestSchema = z.strictObject({ reference: depositReferenceInputSchema });
export const syncDepositLookupSchema = z.object({
  depositId: uuidSchema,
  reference: depositReferenceSchema,
  guestName: z.string(),
  status: depositStatusSchema,
  balanceCents: z.int(),
});
/** Verrechnung an der Kasse; Zahlungs-ID der Kasse ist der Idempotenzschlüssel (DEP-005) */
export const syncDepositApplyRequestSchema = z.strictObject({
  paymentId: uuidSchema,
  billId: uuidSchema,
  employeeId: uuidSchema,
  reference: depositReferenceInputSchema,
  amountCents: cents,
});
export const syncDepositApplicationSchema = z.object({
  paymentId: uuidSchema,
  depositId: uuidSchema,
  reference: depositReferenceSchema,
  amountCents: z.int(),
  balanceAfterCents: z.int(),
  reversed: z.boolean(),
});
export const depositPaymentParamsSchema = z.strictObject({ paymentId: uuidSchema });
