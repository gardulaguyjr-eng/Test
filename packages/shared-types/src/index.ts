/**
 * @boho/shared-types – reine Typdefinitionen, die von mehreren Apps genutzt werden
 * und keine Laufzeitabhängigkeit (Zod, Prisma) mitbringen sollen.
 * Phase 1: Basistypen; fachliche Typen folgen mit den jeweiligen Modulen.
 */

/** UUIDv7 als Zeichenkette (DB-002). */
export type Uuid = string & { readonly __brand?: 'Uuid' };

/** ISO-8601-Zeitpunkt in UTC (DB-004). */
export type IsoInstant = string & { readonly __brand?: 'IsoInstant' };

/** Geldbetrag in Cent als Ganzzahl (DB-005). Niemals Fließkomma. */
export type Cents = number & { readonly __brand?: 'Cents' };

/** Art des angemeldeten Prinzipals (AUTH-*). */
export type PrincipalType = 'user' | 'employee' | 'platform' | 'device';

/** Einheitliches Fehlerformat der API (I18N-003: nur Codes, keine Texte). */
export interface ApiErrorBody {
  error: { code: string; details?: unknown };
  correlationId: string;
}
