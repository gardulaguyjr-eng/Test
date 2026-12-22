import { z } from 'zod';
import { receiptLocaleSchema } from './commands.js';
import { emailSchema, uuidSchema, versionSchema } from './common.js';

/**
 * Firmenkunden für Firmenrechnungen (GST-008, INV-007, Modul 3.8a). Die Angaben landen beim Ausstellen
 * als Snapshot im Beleg; spätere Änderungen am Kunden ändern keinen ausgestellten Beleg (INV-007).
 */
const line = z.string().trim().min(1).max(200);
const extraKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/);
const extraSchema = z.record(extraKey, z.string().trim().max(200)).refine((r) => Object.keys(r).length <= 10, { message: 'too_many' });
/** MwSt.-Nummer: Ländercode und 2 bis 13 Zeichen; Leerzeichen und Punkte werden entfernt */
export const vatNumberSchema = z
  .string()
  .transform((v) => v.replace(/[\s.]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}[A-Z0-9]{2,13}$/));

export const businessCustomerDtoSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  addressLines: z.array(z.string()),
  vatNumber: z.string().nullable(),
  extra: z.record(z.string(), z.string()),
  email: z.string().nullable(),
  locale: receiptLocaleSchema.nullable(),
  note: z.string().nullable(),
  archived: z.boolean(),
  version: z.int(),
  updatedAt: z.iso.datetime(),
});
export type BusinessCustomerDto = z.infer<typeof businessCustomerDtoSchema>;
export const businessCustomerListSchema = z.object({ items: z.array(businessCustomerDtoSchema) });

export const businessCustomerListQuerySchema = z.strictObject({
  /** Suche in Name und MwSt.-Nummer */
  q: z.string().trim().max(100).optional(),
  archived: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const createBusinessCustomerRequestSchema = z.strictObject({
  name: line,
  addressLines: z.array(line).min(1).max(6),
  vatNumber: vatNumberSchema.nullable().default(null),
  extra: extraSchema.default({}),
  email: emailSchema.nullable().default(null),
  locale: receiptLocaleSchema.nullable().default(null),
  note: z.string().trim().max(1000).nullable().default(null),
});

export const updateBusinessCustomerRequestSchema = z.strictObject({
  version: versionSchema,
  name: line.optional(),
  addressLines: z.array(line).min(1).max(6).optional(),
  vatNumber: vatNumberSchema.nullable().optional(),
  extra: extraSchema.optional(),
  email: emailSchema.nullable().optional(),
  locale: receiptLocaleSchema.nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  archived: z.boolean().optional(),
});
