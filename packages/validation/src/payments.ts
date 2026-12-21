import { z } from 'zod';
import { providerRef } from './commands.js';
import { uuidSchema } from './common.js';
import { isoDateSchema } from './catalog.js';

/**
 * Kartenzahlung über den Zahlungsanbieter (Phase 3, Modul 3.5): Bridge → Cloud → Anbieter (DEC-064).
 * Die Cloud ist die einzige Stelle, die den Anbieter anspricht; die Bridge fragt den Status ab.
 */
const cents = z.int().min(1).max(10_000_000);
export const cardAttemptStatusSchema = z.enum(['CREATED', 'PENDING', 'UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED']);

/** Kartenzahlung starten; `paymentId` ist zugleich Idempotenzschlüssel beim Anbieter (PAY-006) */
export const createCardPaymentRequestSchema = z.strictObject({
  paymentId: uuidSchema,
  billId: uuidSchema,
  orderNumber: z.int().min(1).max(10_000_000),
  amountCents: cents,
  tipCents: z.int().min(0).max(10_000_000),
  terminalId: providerRef,
});

/** Erstattung auf die Karte der Originalzahlung (PAY-011); `refundId` ist der Idempotenzschlüssel */
export const createCardRefundRequestSchema = z.strictObject({ refundId: uuidSchema, creditNoteId: uuidSchema, amountCents: cents });

export const cardAttemptDtoSchema = z.object({
  paymentId: uuidSchema,
  kind: z.enum(['PAYMENT', 'REFUND']),
  parentPaymentId: uuidSchema.nullable(),
  status: cardAttemptStatusSchema,
  providerPaymentId: z.string().nullable(),
  amountCents: z.int(),
  tipCents: z.int().nullable(),
  terminalReference: z.string().nullable(),
  failureCode: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});

export const paymentParamsSchema = z.strictObject({ paymentId: uuidSchema });
/** Webhook-Adresse je Mandant: jedes Restaurant hat ein eigenes Konto beim Anbieter (PAY-023) */
export const webhookParamsSchema = z.strictObject({ provider: z.enum(['simulator']), tenantId: uuidSchema });
export const webhookAckSchema = z.object({ received: z.literal(true), duplicate: z.boolean() });

/** Tagesabgleich Anbieter ↔ BOHO OS (PAY-012) */
export const reconciliationQuerySchema = z.strictObject({ locationId: uuidSchema, date: isoDateSchema });
const reconRow = z.object({
  paymentId: uuidSchema.nullable(),
  providerPaymentId: z.string().nullable(),
  method: z.string(),
  bohoStatus: z.string().nullable(),
  providerStatus: z.string().nullable(),
  bohoCents: z.int().nullable(),
  providerCents: z.int().nullable(),
  issue: z.enum(['OK', 'MISSING_AT_PROVIDER', 'MISSING_IN_BOHO', 'STATUS_MISMATCH', 'AMOUNT_MISMATCH', 'MANUAL_CARD']),
});
export const reconciliationReportSchema = z.object({
  locationId: uuidSchema,
  date: isoDateSchema,
  provider: z.string(),
  ok: z.boolean(),
  totals: z.object({ bohoCardCents: z.int(), providerCents: z.int(), manualCardCents: z.int() }),
  rows: z.array(reconRow),
});
