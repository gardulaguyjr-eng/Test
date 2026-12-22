import { z } from 'zod';
import { cutoffSchema } from './admin.js';
import { invoiceRulesSchema, partySnapshotSchema } from './commands.js';
import { uuidSchema } from './common.js';

/**
 * Registrierte Einstellungen (GEN-004). Nur hier definierte Schlüssel sind erlaubt;
 * jeder Wert wird mit seinem Schema validiert und mit Gültigkeitsdatum versioniert.
 */
export const SETTING_DEFINITIONS = {
  'location.businessDayCutoff': { scope: 'location', schema: cutoffSchema, default: '05:00' },
  'auth.posInactivitySeconds': { scope: 'tenant', schema: z.int().min(15).max(3600), default: 60 },
  'auth.offlineSnapshotHours': { scope: 'tenant', schema: z.int().min(1).max(168), default: 72 },
  'auth.lockout': {
    scope: 'tenant',
    schema: z.strictObject({
      threshold: z.int().min(3).max(20),
      baseMinutes: z.int().min(1).max(240),
      maxMinutes: z.int().min(1).max(7 * 24 * 60),
    }),
    default: { threshold: 5, baseMinutes: 15, maxMinutes: 1440 },
  },
  /** Aussteller auf Belegen (INV-005); ohne Aussteller erhält die Bridge keine Kasseneinstellungen */
  'finance.issuer': { scope: 'location', schema: partySnapshotSchema.nullable(), default: null },
  /** Pflichtangaben der Belegvorlage (INV-006, PRT-015, Q-LEG-02); vorläufiger Standard DEC-067 */
  'finance.invoiceRules': {
    scope: 'tenant',
    schema: invoiceRulesSchema,
    default: { issuer: ['name', 'address', 'vatNumber'], customer: ['name', 'address'] },
  },
  /** Steuerrundung (DEC-063): je Beleg und Satz */
  'finance.taxRounding': { scope: 'tenant', schema: z.enum(['PER_RATE', 'PER_LINE']), default: 'PER_RATE' },
  /** Tisch nach dem Schließen (POS-024) */
  'finance.tableAfterClose': { scope: 'location', schema: z.enum(['CLEANING', 'FREE']), default: 'CLEANING' },
  /** Sprache der Kassenbelege */
  'finance.receiptLocale': { scope: 'location', schema: z.enum(['fr', 'de', 'en']), default: 'fr' },
  /** Geräte im Schulungsmodus (INV-017): Belege ohne Nummer, nicht im Umsatz */
  'finance.trainingDeviceIds': { scope: 'location', schema: z.array(uuidSchema).max(50), default: [] },
  /**
   * Zahlungsanbieter je Mandant (PAY-023). Zugangsdaten nie hier, nur im Secret-Store.
   * Bis Q-PAY-01 entschieden ist, gibt es nur den Simulator, und den nicht in Produktion.
   */
  'payment.provider': { scope: 'tenant', schema: z.enum(['NONE', 'SIMULATOR']), default: 'NONE' },
  /** Gutscheine (Q-LEG-09, DEC-065): Laufzeit in Monaten, Erstattung des Restwerts, Steuerart, freie Beträge */
  'voucher.validityMonths': { scope: 'tenant', schema: z.int().min(1).max(360), default: 36 },
  'voucher.refundAllowed': { scope: 'tenant', schema: z.boolean(), default: false },
  'voucher.purpose': { scope: 'tenant', schema: z.enum(['SINGLE', 'MULTI']), default: 'MULTI' },
  'voucher.openRange': {
    scope: 'tenant',
    schema: z.strictObject({ minCents: z.int().min(100).max(1_000_000), maxCents: z.int().min(100).max(10_000_000) }).refine((v) => v.minCents <= v.maxCents),
    default: { minCents: 1_000, maxCents: 50_000 },
  },
  /** Anzahlungen (DEP-013, DEC-065): Besteuerung über die Endrechnung; eine Vorab-Besteuerung ist noch nicht umgesetzt (K-79) */
  'deposit.taxTreatment': { scope: 'tenant', schema: z.enum(['ON_FINAL_INVOICE']), default: 'ON_FINAL_INVOICE' },
} as const satisfies Record<string, { scope: 'tenant' | 'location'; schema: z.ZodType; default: unknown }>;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_DEFINITIONS, key);
}
