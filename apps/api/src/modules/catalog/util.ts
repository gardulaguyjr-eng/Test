import type { Tx } from '@boho/database';
import type { ErrorCode } from '@boho/validation';
import { ApiError, conflict } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';

export type I18n = { fr: string; de: string; en: string; lb?: string };

export function actorId(ctx: RequestContext): string | null {
  return ctx.principal?.type === 'user' ? ctx.principal.userId : null;
}

/** Kalenderdatum (YYYY-MM-DD) ↔ PostgreSQL `date` (Prisma liefert Mitternacht UTC). */
export const toDbDate = (d: string | null | undefined): Date | null | undefined =>
  d === undefined ? undefined : d === null ? null : new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Archivierung über das Feld `archived` (DB-011): true setzt archivedAt, false hebt es auf. */
export function archiveData(archived: boolean | undefined): { archivedAt?: Date | null } {
  if (archived === undefined) return {};
  return { archivedAt: archived ? new Date() : null };
}

/** Optimistische Sperre (DB-008): liefert 409 mit aktueller Version. */
export function assertVersion(current: number, expected: number): void {
  if (current !== expected) throw conflict('CONFLICT_VERSION', { currentVersion: current });
}

/** Übersetzt eine Eindeutigkeitsverletzung (P2002) in einen fachlichen Fehlercode. */
export async function mapUnique<T>(fn: () => Promise<T>, byField: Record<string, ErrorCode>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { code?: string; meta?: { target?: unknown; constraint?: unknown; driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } } } };
    if (err.code === 'P2002') {
      const text = JSON.stringify(err.meta ?? {});
      for (const [field, code] of Object.entries(byField)) if (text.includes(field)) throw new ApiError(409, code);
      throw new ApiError(409, Object.values(byField)[0] ?? 'CONFLICT_VERSION');
    }
    if (err.code === 'P2003') throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    throw e;
  }
}

/** Prüft, dass alle IDs im Mandanten existieren und nicht archiviert sind (RLS begrenzt auf den Mandanten). */
export async function assertActive(
  ids: readonly (string | null | undefined)[],
  load: (ids: string[]) => Promise<{ id: string; archivedAt: Date | null }[]>,
): Promise<void> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === 'string'))];
  if (wanted.length === 0) return;
  const found = await load(wanted);
  if (found.length !== wanted.length || found.some((f) => f.archivedAt)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
}

/** Fehlende Übersetzungen eines i18n-Feldes (I18N-005); lb ist optional und wird nicht gemeldet. */
export function missingTranslations(field: string, value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const v = value as Record<string, unknown>;
  return (['fr', 'de', 'en'] as const).filter((l) => typeof v[l] !== 'string' || !(v[l] as string).trim()).map((l) => `${field}.${l}`);
}

export type { Tx };
