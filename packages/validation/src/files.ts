import { z } from 'zod';
import { uuidSchema, versionSchema } from './common.js';

/**
 * Datei-Uploads (SEC-011) und Katalog-Import/-Export (GEN-008, CAT-019, MIG-001, MIG-007, MIG-008).
 * Der Inhalt kommt binär (`application/octet-stream`), die Metadaten als Query-Parameter.
 */
export const filePurposeSchema = z.enum(['PRODUCT_IMAGE', 'LOGO']);
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** Höchstgröße eines Bildes (2 MiB) */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Höchstgröße einer Importdatei (5 MiB) und Zeilen je Import */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;

/** Anzeigename nur zur Information; nie Teil des Speicherschlüssels */
const originalName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((v) => !/[/\\]/.test(v) && [...v].every((c) => c.charCodeAt(0) >= 0x20), { message: 'invalid_name' });

export const uploadFileQuerySchema = z.strictObject({ purpose: filePurposeSchema, name: originalName.optional() });
export const fileDtoSchema = z.object({
  id: uuidSchema,
  purpose: filePurposeSchema,
  mimeType: z.enum(ALLOWED_IMAGE_TYPES),
  sizeBytes: z.int(),
  sha256: z.string(),
  originalName: z.string().nullable(),
  createdAt: z.string(),
  archived: z.boolean(),
  version: z.int(),
});
export const updateFileRequestSchema = z.strictObject({ version: versionSchema, archived: z.boolean() });

// --- Import / Export --------------------------------------------------------------------------
export const importFormatSchema = z.enum(['csv', 'xlsx']);
export const importStatusSchema = z.enum(['PREVIEWED', 'APPLIED', 'DISCARDED']);
export const importActionSchema = z.enum(['CREATE', 'UPDATE', 'UNCHANGED', 'ERROR']);

export const createImportQuerySchema = z.strictObject({ format: importFormatSchema, name: originalName.optional() });
export const importRowErrorSchema = z.object({ column: z.string().nullable(), code: z.string() });
export const importRowSchema = z.object({
  rowNumber: z.int(),
  key: z.string().nullable(),
  action: importActionSchema,
  errors: z.array(importRowErrorSchema),
  /** geänderte Felder: alter und neuer Wert */
  changes: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).nullable(),
});
/** Abgleichbericht (MIG-007): Anzahlen und Summen, vor und nach der Übernahme vergleichbar */
export const importSummarySchema = z.object({
  rows: z.int(),
  create: z.int(),
  update: z.int(),
  unchanged: z.int(),
  error: z.int(),
  newCategories: z.array(z.string()),
  /** Summe der Preise in Cent je Preisliste laut Datei */
  priceTotals: z.record(z.string(), z.object({ count: z.int(), sumCents: z.int() })),
  fileErrors: z.array(importRowErrorSchema),
});
export const importRunDtoSchema = z.object({
  id: uuidSchema,
  kind: z.literal('CATALOG_PRODUCTS'),
  format: importFormatSchema,
  fileName: z.string().nullable(),
  sourceSha256: z.string(),
  status: importStatusSchema,
  summary: importSummarySchema,
  createdAt: z.string(),
  appliedAt: z.string().nullable(),
  version: z.int(),
});
export const importRunDetailSchema = importRunDtoSchema.extend({ rows: z.array(importRowSchema) });
export const importRunListSchema = z.object({ items: z.array(importRunDtoSchema) });
export const importRowsQuerySchema = z.strictObject({ action: importActionSchema.optional() });
export const applyImportRequestSchema = z.strictObject({ version: versionSchema });
export const discardImportRequestSchema = z.strictObject({ version: versionSchema });
export const exportQuerySchema = z.strictObject({ format: importFormatSchema });
