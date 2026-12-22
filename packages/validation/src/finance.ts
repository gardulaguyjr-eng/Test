import { z } from 'zod';
import { invoiceSnapshotSchema, providerRef } from './commands.js';
import { uuidSchema, versionSchema } from './common.js';
import { isoDateSchema } from './catalog.js';

/**
 * Finanzdaten in der Cloud (Phase 3, Modul 3.4): Kassen, Nummernkreise, Belegarchiv und
 * Integritätsprüfung (INV-004, INV-009, DB-007, OFF-027). Belege entstehen ausschließlich auf der
 * Bridge; die Cloud liest sie nur.
 */
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });
const registerName = z.string().trim().min(1).max(40);

// --- Kassen ---------------------------------------------------------------------------------
const registerFields = {
  name: registerName,
  deviceIds: z.array(uuidSchema).max(50),
  receiptPrinterId: uuidSchema.nullable(),
  drawerPrinterId: uuidSchema.nullable(),
  /** Kartenterminal beim Zahlungsanbieter (PAY-014); ohne Terminal keine integrierte Kartenzahlung */
  terminalId: providerRef.nullable(),
};
export const createCashRegisterRequestSchema = z.strictObject({
  locationId: uuidSchema,
  ...registerFields,
  deviceIds: registerFields.deviceIds.default([]),
  receiptPrinterId: registerFields.receiptPrinterId.default(null),
  drawerPrinterId: registerFields.drawerPrinterId.default(null),
  terminalId: registerFields.terminalId.default(null),
});
export const updateCashRegisterRequestSchema = z.strictObject({
  name: registerFields.name.optional(),
  deviceIds: registerFields.deviceIds.optional(),
  receiptPrinterId: registerFields.receiptPrinterId.optional(),
  drawerPrinterId: registerFields.drawerPrinterId.optional(),
  terminalId: registerFields.terminalId.optional(),
  archived: z.boolean().optional(),
  version: versionSchema,
});
export const cashRegisterDtoSchema = z.object({ id: uuidSchema, locationId: uuidSchema, ...registerFields, archived: z.boolean(), version: z.int() });
export const cashRegisterListSchema = listOf(cashRegisterDtoSchema);

// --- Nummernkreise (INV-004) ----------------------------------------------------------------
export const numberSequenceTypeSchema = z.enum(['RECEIPT', 'INVOICE', 'CREDIT_NOTE']);
export const sequencePrefixSchema = z.string().regex(/^[A-Z0-9-]{0,12}$/);
export const createNumberSequenceRequestSchema = z.strictObject({
  locationId: uuidSchema,
  type: numberSequenceTypeSchema,
  prefix: sequencePrefixSchema,
  /** einen bestehenden aktiven Nummernkreis derselben Art archivieren (neuer Präfix) */
  replaceActive: z.boolean().default(false),
});
export const numberSequenceDtoSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  type: numberSequenceTypeSchema,
  prefix: sequencePrefixSchema,
  archived: z.boolean(),
  createdAt: z.iso.datetime(),
  issuedCount: z.int(),
  lastNumber: z.string().nullable(),
});
export const numberSequenceListSchema = listOf(numberSequenceDtoSchema);
export const financeLocationQuerySchema = z.strictObject({ locationId: uuidSchema.optional(), includeArchived: z.enum(['true', 'false']).default('false') });

// --- Belegarchiv (INV-009, INV-020) ---------------------------------------------------------
export const invoiceListQuerySchema = z
  .strictObject({
    locationId: uuidSchema.optional(),
    from: isoDateSchema,
    to: isoDateSchema,
    type: numberSequenceTypeSchema.optional(),
    orderId: uuidSchema.optional(),
    includeTraining: z.enum(['true', 'false']).default('false'),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'range' })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 92, { path: ['to'], message: 'range_too_long' });
export const invoiceSummarySchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  type: numberSequenceTypeSchema,
  number: z.string().nullable(),
  training: z.boolean(),
  businessDate: isoDateSchema,
  orderId: uuidSchema.nullable(),
  correctsId: uuidSchema.nullable(),
  totalGrossCents: z.int(),
  totalTaxCents: z.int(),
  tipCents: z.int(),
  issuedAt: z.iso.datetime(),
  hash: z.string(),
});
export const invoiceListSchema = z.object({ items: z.array(invoiceSummarySchema), truncated: z.boolean() });
export const invoiceDetailSchema = invoiceSummarySchema.extend({
  previousHash: z.string().nullable(),
  snapshot: invoiceSnapshotSchema,
  creditNoteIds: z.array(uuidSchema),
});

// --- Integritätsprüfung (INV-004, INV-009, OFF-027) -----------------------------------------
export const financeIntegrityQuerySchema = z.strictObject({ locationId: uuidSchema.optional() });
export const financeIntegrityReportSchema = z.object({
  ok: z.boolean(),
  checkedAt: z.iso.datetime(),
  invoicesChecked: z.int(),
  sequences: z.array(
    z.object({
      sequenceId: uuidSchema,
      locationId: uuidSchema,
      issuedCount: z.int(),
      maxNo: z.int(),
      missingNos: z.array(z.int()),
      chainBreakNos: z.array(z.int()),
    }),
  ),
  hashMismatchIds: z.array(uuidSchema),
  replay: z.array(
    z.object({
      locationId: uuidSchema,
      entries: z.int(),
      missing: z.object({ invoices: z.array(uuidSchema), payments: z.array(uuidSchema), movements: z.array(z.string()) }),
    }),
  ),
});

/** PDF eines archivierten Belegs (INV-008); Sprache wählbar (I18N-007), sonst die des Belegs */
export const invoicePdfQuerySchema = z.strictObject({ locale: z.enum(['fr', 'de', 'en']).optional() });
