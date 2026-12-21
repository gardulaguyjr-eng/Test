import { VOUCHER_ALPHABET, voucherCheckChar } from '../voucher/code.js';

/**
 * Anzahlungs-Ledger (DEP-003, DEP-005, DEP-006, DEP-008, DEP-011).
 *
 * Eine Anzahlung ist eine Forderung (`requiredCents`) mit einem Ledger. Der Stand ist ausschließlich die
 * Summe der Buchungen; jede Buchung hat einen eigenen Idempotenzschlüssel.
 *
 * Buchungsarten und Vorzeichen:
 *   RECEIVE (+, Zahlungseingang) · APPLY (−, Verrechnung auf einem Beleg, Schlüssel = Zahlungs-ID)
 *   REVERSE_APPLY (+, hebt eine Verrechnung auf) · REFUND (−, Erstattung) · CANCEL (0, Forderung ohne Eingang aufgehoben)
 *   FORFEIT (−, Verfall/No-show; Regeln folgen mit Phase 4, DEP-007)
 */
export const DEPOSIT_ENTRY_TYPES = ['RECEIVE', 'APPLY', 'REVERSE_APPLY', 'REFUND', 'CANCEL', 'FORFEIT'] as const;
export type DepositEntryType = (typeof DEPOSIT_ENTRY_TYPES)[number];
/** AWAITING: noch kein Eingang · OPEN: Guthaben vorhanden · CLOSED: verbraucht/erstattet · CANCELLED */
export type DepositStatus = 'AWAITING' | 'OPEN' | 'CLOSED' | 'CANCELLED';

export interface DepositEntry {
  type: DepositEntryType;
  amountCents: number;
  /** UTC-Zeitpunkt */
  at: string;
  idempotencyKey: string;
  /** bei REVERSE_APPLY: Schlüssel der aufgehobenen Verrechnung */
  reverses?: string | null;
}

export type DepositErrorCode =
  | 'DEPOSIT_CANCELLED'
  | 'DEPOSIT_NOT_PAID'
  | 'DEPOSIT_INSUFFICIENT'
  | 'DEPOSIT_AMOUNT_INVALID'
  | 'DEPOSIT_USED'
  | 'DEPOSIT_IDEMPOTENCY_MISMATCH'
  | 'DEPOSIT_APPLICATION_NOT_FOUND';

export class DepositError extends Error {
  constructor(
    readonly code: DepositErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'DepositError';
  }
}
const fail = (code: DepositErrorCode, details?: Record<string, unknown>): never => {
  throw new DepositError(code, details);
};

export interface DepositView {
  requiredCents: number;
  receivedCents: number;
  appliedCents: number;
  refundedCents: number;
  forfeitedCents: number;
  balanceCents: number;
  /** noch nicht eingegangener Teil der Forderung (nie negativ) */
  outstandingCents: number;
  status: DepositStatus;
}

/** Stand zu einem Zeitpunkt; nur Buchungen bis `asOf` (UTC, einschließlich) zählen (DEP-011) */
export function depositView(requiredCents: number, entries: readonly DepositEntry[], asOf?: string): DepositView {
  const list = asOf ? entries.filter((e) => e.at <= asOf) : entries;
  let received = 0;
  let applied = 0;
  let refunded = 0;
  let forfeited = 0;
  let balance = 0;
  let cancelled = false;
  for (const e of list) {
    balance += e.amountCents;
    if (e.type === 'RECEIVE') received += e.amountCents;
    if (e.type === 'APPLY' || e.type === 'REVERSE_APPLY') applied -= e.amountCents;
    if (e.type === 'REFUND') refunded -= e.amountCents;
    if (e.type === 'FORFEIT') forfeited -= e.amountCents;
    if (e.type === 'CANCEL') cancelled = true;
  }
  const status: DepositStatus = cancelled ? 'CANCELLED' : received === 0 ? 'AWAITING' : balance > 0 ? 'OPEN' : 'CLOSED';
  return { requiredCents, receivedCents: received, appliedCents: applied, refundedCents: refunded, forfeitedCents: forfeited, balanceCents: balance, outstandingCents: Math.max(0, requiredCents - received), status };
}

export interface DepositPlan {
  entry: DepositEntry;
  /** false: Buchung existierte bereits (Wiederholung) */
  created: boolean;
}

function existing(entries: readonly DepositEntry[], key: string, type: DepositEntryType, amountCents: number): DepositEntry | null {
  const e = entries.find((x) => x.idempotencyKey === key);
  if (!e) return null;
  if (e.type !== type || e.amountCents !== amountCents) fail('DEPOSIT_IDEMPOTENCY_MISMATCH', { idempotencyKey: key });
  return e;
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

/** Zahlungseingang (Überweisung, externe Zahlung; Karte über den Anbieter folgt mit Phase 4) */
export function planDepositReceive(requiredCents: number, entries: readonly DepositEntry[], o: { amountCents: number; at: string; idempotencyKey: string }): DepositPlan {
  const again = existing(entries, o.idempotencyKey, 'RECEIVE', o.amountCents);
  if (again) return { entry: again, created: false };
  if (!positive(o.amountCents)) fail('DEPOSIT_AMOUNT_INVALID');
  if (depositView(requiredCents, entries).status === 'CANCELLED') fail('DEPOSIT_CANCELLED');
  return { entry: { type: 'RECEIVE', amountCents: o.amountCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Verrechnung auf einem Beleg (DEP-005), auch teilweise; idempotent über die Zahlungs-ID */
export function planDepositApply(requiredCents: number, entries: readonly DepositEntry[], o: { amountCents: number; at: string; idempotencyKey: string }): DepositPlan {
  const again = existing(entries, o.idempotencyKey, 'APPLY', -o.amountCents);
  if (again) return { entry: again, created: false };
  if (!positive(o.amountCents)) fail('DEPOSIT_AMOUNT_INVALID');
  const v = depositView(requiredCents, entries);
  if (v.status === 'CANCELLED') fail('DEPOSIT_CANCELLED');
  if (v.status === 'AWAITING') fail('DEPOSIT_NOT_PAID');
  if (o.amountCents > v.balanceCents) fail('DEPOSIT_INSUFFICIENT', { balanceCents: v.balanceCents });
  return { entry: { type: 'APPLY', amountCents: -o.amountCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Verrechnung aufheben (Zahlung an der Kasse storniert) */
export function planDepositReverseApply(entries: readonly DepositEntry[], o: { applicationKey: string; at: string; idempotencyKey: string }): DepositPlan {
  const a = entries.find((e) => e.idempotencyKey === o.applicationKey && e.type === 'APPLY') ?? fail('DEPOSIT_APPLICATION_NOT_FOUND');
  const again = existing(entries, o.idempotencyKey, 'REVERSE_APPLY', -a.amountCents);
  if (again) return { entry: again, created: false };
  if (entries.some((e) => e.type === 'REVERSE_APPLY' && e.reverses === o.applicationKey)) fail('DEPOSIT_USED', { reason: 'already_reversed' });
  return { entry: { type: 'REVERSE_APPLY', amountCents: -a.amountCents, at: o.at, idempotencyKey: o.idempotencyKey, reverses: o.applicationKey }, created: true };
}

/** Teil- oder Vollerstattung des Guthabens (DEP-006) */
export function planDepositRefund(requiredCents: number, entries: readonly DepositEntry[], o: { amountCents: number; at: string; idempotencyKey: string }): DepositPlan {
  const again = existing(entries, o.idempotencyKey, 'REFUND', -o.amountCents);
  if (again) return { entry: again, created: false };
  if (!positive(o.amountCents)) fail('DEPOSIT_AMOUNT_INVALID');
  const v = depositView(requiredCents, entries);
  if (v.status === 'CANCELLED') fail('DEPOSIT_CANCELLED');
  if (o.amountCents > v.balanceCents) fail('DEPOSIT_INSUFFICIENT', { balanceCents: v.balanceCents });
  return { entry: { type: 'REFUND', amountCents: -o.amountCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Forderung aufheben, solange nichts eingegangen ist */
export function planDepositCancel(requiredCents: number, entries: readonly DepositEntry[], o: { at: string; idempotencyKey: string }): DepositPlan {
  const again = existing(entries, o.idempotencyKey, 'CANCEL', 0);
  if (again) return { entry: again, created: false };
  const v = depositView(requiredCents, entries);
  if (v.status === 'CANCELLED') fail('DEPOSIT_CANCELLED');
  if (v.receivedCents > 0) fail('DEPOSIT_USED', { receivedCents: v.receivedCents });
  return { entry: { type: 'CANCEL', amountCents: 0, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Summe der Guthaben aller Anzahlungen zu einem Zeitpunkt (Verbindlichkeit, DEP-011) */
export function depositLiability(deposits: readonly { requiredCents: number; entries: readonly DepositEntry[] }[], asOf: string): { count: number; balanceCents: number; awaitingCents: number } {
  let count = 0;
  let balance = 0;
  let awaiting = 0;
  for (const d of deposits) {
    const v = depositView(d.requiredCents, d.entries, asOf);
    if (v.status === 'OPEN') {
      count++;
      balance += v.balanceCents;
    }
    if (v.status === 'AWAITING') awaiting += v.requiredCents;
  }
  return { count, balanceCents: balance, awaitingCents: awaiting };
}

// ------------------------------------------------------------------ Referenz (DEP-003)
/** Länge der Referenz ohne Präfix: 7 Zufallszeichen und ein Prüfzeichen */
export const DEPOSIT_REFERENCE_LENGTH = 8;
export const DEPOSIT_REFERENCE_PREFIX = 'AZ';

/**
 * Zahlungsreferenz für Überweisungstext und Kasse, z. B. `AZ-K7QZ-2B4D`. Gleiches Alphabet wie
 * Gutscheincodes (ohne 0/O, 1/I/L) und Prüfzeichen gegen Tippfehler. Die Referenz ist kein Geheimnis;
 * die Eindeutigkeit sichert die Datenbank, die Kasse zeigt vor der Verrechnung den Namen an.
 */
export function generateDepositReference(random: (n: number) => Uint8Array = defaultRandom): string {
  const n = VOUCHER_ALPHABET.length;
  const limit = 256 - (256 % n);
  let payload = '';
  while (payload.length < DEPOSIT_REFERENCE_LENGTH - 1) {
    for (const b of random(16)) {
      if (b >= limit) continue;
      payload += VOUCHER_ALPHABET[b % n];
      if (payload.length === DEPOSIT_REFERENCE_LENGTH - 1) break;
    }
  }
  return formatDepositReference(payload + voucherCheckChar(payload));
}

/** Großschreibung, ohne Präfix, Leerzeichen und Bindestriche */
export function normalizeDepositReference(input: string): string {
  const c = input.toUpperCase().replace(/[\s-]+/g, '');
  return c.startsWith(DEPOSIT_REFERENCE_PREFIX) && c.length === DEPOSIT_REFERENCE_LENGTH + DEPOSIT_REFERENCE_PREFIX.length ? c.slice(DEPOSIT_REFERENCE_PREFIX.length) : c;
}

export function isValidDepositReference(input: string): boolean {
  const c = normalizeDepositReference(input);
  if (c.length !== DEPOSIT_REFERENCE_LENGTH) return false;
  for (const ch of c) if (!VOUCHER_ALPHABET.includes(ch)) return false;
  return voucherCheckChar(c.slice(0, -1)) === c.at(-1);
}

export function formatDepositReference(input: string): string {
  const c = normalizeDepositReference(input);
  return `${DEPOSIT_REFERENCE_PREFIX}-${c.slice(0, 4)}-${c.slice(4)}`;
}

function defaultRandom(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}
