import { DomainError } from '../tax.js';

/**
 * Zahlungen (PAY-004…011, PAY-020): Zahlungsarten, Zustandsautomat und Deckung eines Belegs.
 * Beträge in Cent (DB-004); Trinkgeld getrennt vom Belegbetrag (PAY-010, DEC-065).
 */
export const PAYMENT_METHODS = ['CASH', 'CARD', 'CARD_MANUAL', 'VOUCHER', 'DEPOSIT', 'TRANSFER', 'EXTERNAL'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Zahlungsarten, die ohne Internet möglich sind (OFF-011, PAY-015, DEC-016, DEC-064) */
export const OFFLINE_METHODS: readonly PaymentMethod[] = ['CASH', 'CARD_MANUAL', 'EXTERNAL'];

export const PAYMENT_STATUSES = ['CREATED', 'PENDING', 'UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type StatusSource = 'POS' | 'BRIDGE' | 'WEBHOOK' | 'POLL' | 'MANUAL';

/**
 * Erlaubte Übergänge (PAY-005). Ein Status geht nur vorwärts (PAY-008): ein verspäteter Webhook mit
 * einem älteren Status wird ignoriert, nicht angewandt. `UNKNOWN` heißt: Ausgang unklar, wird beim
 * Anbieter abgefragt – nie neu belastet (PAY-007).
 */
const NEXT: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: ['PENDING', 'UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED'],
  PENDING: ['UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED'],
  UNKNOWN: ['PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED'],
  SUCCEEDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export type TransitionResult = { kind: 'apply'; status: PaymentStatus } | { kind: 'ignore'; reason: 'SAME' | 'STALE' };

/** Prüft einen Statuswechsel. Unzulässige Rückschritte werden ignoriert; widersprüchliche Endzustände sind ein Fehler. */
export function transitionPayment(current: PaymentStatus, incoming: PaymentStatus): TransitionResult {
  if (current === incoming && incoming !== 'PARTIALLY_REFUNDED') return { kind: 'ignore', reason: 'SAME' };
  if (NEXT[current].includes(incoming)) return { kind: 'apply', status: incoming };
  // z. B. PENDING nach SUCCEEDED (verspäteter Webhook): veraltet, ignorieren
  if (isFinal(current) && !isFinal(incoming)) return { kind: 'ignore', reason: 'STALE' };
  if (isSettled(current) && incoming === 'SUCCEEDED') return { kind: 'ignore', reason: 'STALE' };
  throw new DomainError('PAYMENT_TRANSITION_INVALID', `payment cannot go from ${current} to ${incoming}`);
}

export const isFinal = (s: PaymentStatus) => s !== 'CREATED' && s !== 'PENDING' && s !== 'UNKNOWN';
/** Zahlung hat Geld bewegt (zählt zur Deckung, ggf. abzüglich Erstattungen) */
export const isSettled = (s: PaymentStatus) => s === 'SUCCEEDED' || s === 'PARTIALLY_REFUNDED' || s === 'REFUNDED';
/** Ausgang noch offen: kein neuer Versuch über denselben Betrag (PAY-007) */
export const isInFlight = (s: PaymentStatus) => s === 'CREATED' || s === 'PENDING' || s === 'UNKNOWN';

export interface PaymentLike {
  paymentId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  /** auf den Beleg angerechneter Betrag (ohne Trinkgeld, ohne Rückgeld) */
  amountCents: number;
  tipCents: number;
  /** bereits erstattet (Summe der Erstattungen) */
  refundedCents: number;
}

export interface Coverage {
  totalCents: number;
  paidCents: number;
  /** Zahlungen mit offenem Ausgang */
  inFlightCents: number;
  remainingCents: number;
  tipCents: number;
  /** Beleg kann abgeschlossen werden (INV-020) */
  covered: boolean;
}

/** Deckung eines (Teil-)Belegs durch seine Zahlungen (PAY-009, INV-020) */
export function coverage(totalCents: number, payments: readonly PaymentLike[]): Coverage {
  let paid = 0;
  let inFlight = 0;
  let tips = 0;
  for (const p of payments) {
    if (isSettled(p.status)) {
      paid += p.amountCents;
      tips += p.tipCents;
    } else if (isInFlight(p.status)) inFlight += p.amountCents;
  }
  const remaining = Math.max(0, totalCents - paid);
  return { totalCents, paidCents: paid, inFlightCents: inFlight, remainingCents: remaining, tipCents: tips, covered: paid >= totalCents && inFlight === 0 };
}

export interface CashTender {
  /** angerechnet auf den Beleg */
  amountCents: number;
  tipCents: number;
  changeCents: number;
}

/**
 * Barzahlung: Vom gegebenen Betrag werden höchstens der offene Rest und das gewünschte Trinkgeld
 * angerechnet; der Rest ist Rückgeld.
 */
export function cashTender(remainingCents: number, givenCents: number, tipCents = 0): CashTender {
  for (const v of [remainingCents, givenCents, tipCents]) {
    if (!Number.isSafeInteger(v) || v < 0) throw new DomainError('PAYMENT_INVALID', `invalid amount: ${v}`);
  }
  if (givenCents === 0) throw new DomainError('PAYMENT_INVALID', 'nothing given');
  const amount = Math.min(givenCents, remainingCents);
  const tip = Math.min(tipCents, givenCents - amount);
  return { amountCents: amount, tipCents: tip, changeCents: givenCents - amount - tip };
}

/** Prüft einen Zahlungsbetrag gegen den offenen Rest (keine Überzahlung außer Bargeld mit Rückgeld) */
export function assertPaymentAmount(remainingCents: number, amountCents: number, tipCents: number): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new DomainError('PAYMENT_INVALID', `invalid amount: ${amountCents}`);
  if (!Number.isSafeInteger(tipCents) || tipCents < 0) throw new DomainError('PAYMENT_INVALID', `invalid tip: ${tipCents}`);
  if (amountCents > remainingCents) throw new DomainError('PAYMENT_INVALID', `amount ${amountCents} exceeds open ${remainingCents}`);
}

/** Höchstbetrag einer Erstattung (PAY-011) */
export function refundableCents(p: PaymentLike): number {
  return isSettled(p.status) ? p.amountCents + p.tipCents - p.refundedCents : 0;
}

export function statusAfterRefund(p: PaymentLike, refundCents: number): PaymentStatus {
  const max = refundableCents(p);
  if (!Number.isSafeInteger(refundCents) || refundCents <= 0 || refundCents > max) {
    throw new DomainError('PAYMENT_INVALID', `refund must be between 1 and ${max}: ${refundCents}`);
  }
  return refundCents === max ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
}
