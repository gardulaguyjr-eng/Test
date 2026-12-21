import { z } from 'zod';
import { isoDateSchema } from './catalog.js';
import { uuidSchema } from './common.js';

/**
 * Gutscheine (Phase 3, Modul 3.6). Codes werden nie in Listen oder Antworten zurückgegeben,
 * nur die letzten vier Zeichen (SEC-022). Jede Wertänderung ist eine Buchung (VOU-006) mit
 * Idempotenzschlüssel (VOU-018).
 */
const cents = z.int().min(1).max(10_000_000);
const reason = z.string().trim().min(3).max(500);
const shortText = z.string().trim().min(1).max(200);
/** Eingabe eines Codes: BOHO-Format oder importierter Fremdcode (Länge begrenzt, Rest prüft der Dienst) */
export const voucherCodeInputSchema = z.string().min(4).max(60);

export const voucherStatusSchema = z.enum(['ACTIVE', 'REDEEMED', 'EXPIRED', 'CANCELLED', 'BLOCKED', 'PENDING']);
export const voucherEntryTypeSchema = z.enum(['ISSUE', 'IMPORT', 'REDEEM', 'REVERSE_REDEEM', 'EXTEND', 'CANCEL', 'REFUND', 'EXPIRE', 'BLOCK', 'UNBLOCK']);

export const voucherDtoSchema = z.object({
  id: uuidSchema,
  codeLast4: z.string(),
  kind: z.enum(['FIXED', 'OPEN']),
  purpose: z.enum(['SINGLE', 'MULTI']),
  source: z.enum(['POS', 'ONLINE', 'IMPORT']),
  status: voucherStatusSchema,
  balanceCents: z.int(),
  initialCents: z.int(),
  redeemedCents: z.int(),
  validUntil: isoDateSchema.nullable(),
  locationId: uuidSchema.nullable(),
  saleInvoiceId: uuidSchema.nullable(),
  recipientName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const voucherEntryDtoSchema = z.object({
  id: uuidSchema,
  type: voucherEntryTypeSchema,
  amountCents: z.int(),
  validUntil: isoDateSchema.nullable(),
  at: z.iso.datetime(),
  reason: z.string().nullable(),
  locationId: uuidSchema.nullable(),
  invoiceId: uuidSchema.nullable(),
  paymentId: uuidSchema.nullable(),
});
export const voucherDetailDtoSchema = voucherDtoSchema.extend({
  buyerName: z.string().nullable(),
  buyerEmail: z.string().nullable(),
  recipientEmail: z.string().nullable(),
  message: z.string().nullable(),
  entries: z.array(voucherEntryDtoSchema),
});
export const voucherListSchema = z.object({ items: z.array(voucherDtoSchema), nextBefore: z.iso.datetime().nullable() });
export const voucherListQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.iso.datetime().optional(),
});

/** Prüfung eines vollständigen Codes (VOU-014): begrenzt, protokolliert, Sperre nach Fehlversuchen */
export const voucherLookupRequestSchema = z.strictObject({ code: voucherCodeInputSchema });

export const voucherExtendRequestSchema = z.strictObject({ idempotencyKey: uuidSchema, validUntil: isoDateSchema, reason });
export const voucherCancelRequestSchema = z.strictObject({ idempotencyKey: uuidSchema, reason });
export const voucherRefundRequestSchema = z.strictObject({ idempotencyKey: uuidSchema, amountCents: cents, reason });
export const voucherBlockRequestSchema = z.strictObject({ idempotencyKey: uuidSchema, block: z.boolean(), reason });
export const voucherPartyUpdateSchema = z.strictObject({
  buyerName: shortText.nullable().optional(),
  buyerEmail: z.email().max(254).nullable().optional(),
  recipientName: shortText.nullable().optional(),
  recipientEmail: z.email().max(254).nullable().optional(),
  message: z.string().trim().max(500).nullable().optional(),
});

/** Import bestehender Gutscheine mit Originalcode und Restwert (VOU-016, MIG-005) */
export const voucherImportRequestSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        code: voucherCodeInputSchema,
        balanceCents: cents,
        validUntil: isoDateSchema,
        kind: z.enum(['FIXED', 'OPEN']).default('FIXED'),
        recipientName: shortText.nullable().default(null),
      }),
    )
    .min(1)
    .max(1000),
  reason,
});
export const voucherImportResultSchema = z.object({
  created: z.int(),
  existing: z.int(),
  errors: z.array(z.object({ index: z.int(), code: z.string() })),
});

export const voucherLiabilityQuerySchema = z.strictObject({ date: isoDateSchema });
export const voucherLiabilitySchema = z.object({
  asOfDate: isoDateSchema,
  openCents: z.int(),
  expiredUnbookedCents: z.int(),
  rows: z.array(z.object({ status: voucherStatusSchema, count: z.int(), balanceCents: z.int() })),
});

// ---------------------------------------------------------------- Einlösung über die Bridge (Modul 3.6b)
/** Einlösung an der Kasse; Zahlungs-ID der Kasse ist der Idempotenzschlüssel (VOU-005, TST-026) */
export const syncVoucherRedeemRequestSchema = z.strictObject({
  paymentId: uuidSchema,
  billId: uuidSchema,
  employeeId: uuidSchema,
  code: voucherCodeInputSchema,
  amountCents: z.int().min(1).max(10_000_000),
});
/** Ausgabe eines an der Kasse verkauften Gutscheins (Modul 3.6b); Schlüssel = Beleg:Position:Einheit */
export const syncVoucherSaleRequestSchema = z.strictObject({
  saleKey: z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}:\d{1,4}$/),
  invoiceId: uuidSchema,
  lineId: uuidSchema,
  employeeId: uuidSchema,
  kind: z.enum(['FIXED', 'OPEN']),
  amountCents: z.int().min(1).max(10_000_000),
});
/** Antwort mit vollständigem Code: nur für den Gutscheindruck an der Bridge, nie protokolliert */
export const syncVoucherSaleSchema = z.object({
  saleKey: z.string(),
  voucherId: uuidSchema,
  code: z.string(),
  codeLast4: z.string(),
  amountCents: z.int(),
  validUntil: isoDateSchema,
});
export const syncVoucherRedemptionSchema = z.object({
  paymentId: uuidSchema,
  voucherId: uuidSchema,
  codeLast4: z.string(),
  amountCents: z.int(),
  balanceAfterCents: z.int(),
  reversed: z.boolean(),
});
export const voucherPaymentParamsSchema = z.strictObject({ paymentId: uuidSchema });
