import { z } from 'zod';
import { ERROR_CODES } from './errors.js';

export const LOCALES = ['fr', 'de', 'en', 'lb'] as const;
export const UI_LOCALES = ['fr', 'de', 'en'] as const;
export const localeSchema = z.enum(LOCALES);

export const uuidSchema = z.uuid();
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
/** Passwort als Eingabe; die Richtlinie prüft der Server (AUTH-002). */
export const passwordInputSchema = z.string().min(1).max(1024);

/** Übersetzbarer Text (DB-012): fr/de/en Pflicht, lb optional. */
export const i18nTextSchema = z.strictObject({
  fr: z.string().trim().min(1).max(200),
  de: z.string().trim().min(1).max(200),
  en: z.string().trim().min(1).max(200),
  lb: z.string().trim().min(1).max(200).optional(),
});

export const idParamsSchema = z.strictObject({ id: uuidSchema });
export const versionSchema = z.int().min(1);

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    details: z.unknown().optional(),
  }),
  correlationId: z.string(),
});

export const okResponseSchema = z.object({ ok: z.literal(true) });
