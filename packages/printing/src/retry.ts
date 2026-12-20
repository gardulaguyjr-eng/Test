/**
 * Entscheidung nach einem Druckversuch (PRT-004, PRT-005, PRT-011). Reine Funktion; die persistente
 * Warteschlange der Bridge (Modul 2.8) speichert den Zustand und ruft sie nach jedem Versuch auf.
 */
export type JobStatus = 'QUEUED' | 'SENDING' | 'PRINTED' | 'RETRYING' | 'FAILED' | 'CANCELLED';

/** Ergebnis eines Versuchs aus Sicht des Transports */
export type AttemptOutcome =
  | { kind: 'PRINTED' }
  /** sicher nicht gedruckt (keine Verbindung, Papier leer, Deckel offen …): gefahrlos wiederholbar */
  | { kind: 'NOT_PRINTED'; reason: NotPrintedReason }
  /** Daten (teilweise) gesendet, aber keine Bestätigung: ggf. schon gedruckt */
  | { kind: 'UNKNOWN_OUTCOME'; reason: 'connection_lost' | 'confirmation_timeout' };
export type NotPrintedReason = 'connect_failed' | 'connect_timeout' | 'status_timeout' | 'paper_out' | 'cover_open' | 'printer_error';

export interface RetryPolicy {
  /** Versuche auf einem Drucker, bevor auf den Ersatzdrucker umgeleitet wird */
  attemptsPerPrinter: number;
  /** Wartezeiten zwischen Versuchen; der letzte Wert gilt für alle weiteren */
  backoffMs: readonly number[];
  /** Obergrenze aller Versuche eines Auftrags */
  maxAttempts: number;
}
export const DEFAULT_RETRY_POLICY: RetryPolicy = { attemptsPerPrinter: 3, backoffMs: [2_000, 5_000, 15_000, 30_000], maxAttempts: 8 };

export interface JobState {
  printerId: string;
  /** Versuche insgesamt */
  attempts: number;
  /** Versuche auf dem aktuellen Drucker */
  attemptsOnPrinter: number;
  usedFallback: boolean;
  /** nächster Druck wird als „WIEDERHOLUNG – ggf. doppelt“ gekennzeichnet */
  markRetry: boolean;
}
export type Alert = 'fallback' | 'failed';
export type Decision =
  | { status: 'PRINTED'; state: JobState }
  | { status: 'RETRYING'; state: JobState; delayMs: number; alert?: Alert }
  | { status: 'FAILED'; state: JobState; alert: 'failed' };

export function initialJobState(printerId: string): JobState {
  return { printerId, attempts: 0, attemptsOnPrinter: 0, usedFallback: false, markRetry: false };
}

export function decideAfterAttempt(state: JobState, outcome: AttemptOutcome, ctx: { fallbackPrinterId: string | null; policy?: RetryPolicy }): Decision {
  const policy = ctx.policy ?? DEFAULT_RETRY_POLICY;
  const next: JobState = { ...state, attempts: state.attempts + 1, attemptsOnPrinter: state.attemptsOnPrinter + 1 };
  if (outcome.kind === 'PRINTED') return { status: 'PRINTED', state: { ...next, markRetry: false } };
  // Unbekannter Ausgang: lieber ein gekennzeichnetes Duplikat als ein verlorener Bon (PRT-011)
  if (outcome.kind === 'UNKNOWN_OUTCOME') next.markRetry = true;
  if (next.attempts >= policy.maxAttempts) return { status: 'FAILED', state: next, alert: 'failed' };
  const delayMs = policy.backoffMs[Math.min(next.attemptsOnPrinter - 1, policy.backoffMs.length - 1)] ?? 0;
  if (next.attemptsOnPrinter >= policy.attemptsPerPrinter) {
    if (ctx.fallbackPrinterId && !next.usedFallback && ctx.fallbackPrinterId !== next.printerId) {
      // Umleitung sofort, ohne Wartezeit: in der Küche wartet jemand auf den Bon
      return { status: 'RETRYING', state: { ...next, printerId: ctx.fallbackPrinterId, attemptsOnPrinter: 0, usedFallback: true }, delayMs: 0, alert: 'fallback' };
    }
    return { status: 'FAILED', state: next, alert: 'failed' };
  }
  return { status: 'RETRYING', state: next, delayMs };
}
