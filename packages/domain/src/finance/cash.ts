import { DomainError } from '../tax.js';

/**
 * Kassensitzung und Bargeld (CASH-001…015). Bewegungen sind append-only (DB-007); Bestand und
 * Differenz werden immer aus ihnen berechnet (DB-016). Korrekturen sind neue Buchungen (CASH-009).
 */
export const CASH_MOVEMENT_TYPES = ['SALE', 'REFUND', 'PAY_IN', 'PAY_OUT', 'TIP_OUT', 'SAFE_DROP', 'DRAWER_OPEN_NO_SALE', 'CORRECTION'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export interface CashMovement {
  movementId: string;
  type: CashMovementType;
  /** Betrag immer positiv; Richtung aus dem Typ. Ausnahme CORRECTION: mit Vorzeichen. DRAWER_OPEN_NO_SALE: 0 */
  amountCents: number;
  reason: string | null;
  employeeId: string;
  at: string;
}

const SIGN: Record<Exclude<CashMovementType, 'CORRECTION'>, 1 | -1 | 0> = {
  SALE: 1,
  REFUND: -1,
  PAY_IN: 1,
  PAY_OUT: -1,
  TIP_OUT: -1,
  SAFE_DROP: -1,
  DRAWER_OPEN_NO_SALE: 0,
};

/** Grund ist Pflicht bei Einlage, Ausgabe, Abschöpfung, Korrektur und Öffnen ohne Verkauf (CASH-005, 009, 010) */
export const REASON_REQUIRED: readonly CashMovementType[] = ['PAY_IN', 'PAY_OUT', 'SAFE_DROP', 'CORRECTION', 'DRAWER_OPEN_NO_SALE'];

export function assertMovement(m: Pick<CashMovement, 'type' | 'amountCents' | 'reason'>): void {
  if (!Number.isSafeInteger(m.amountCents)) throw new DomainError('CASH_INVALID', `integer cents expected: ${m.amountCents}`);
  if (m.type === 'DRAWER_OPEN_NO_SALE') {
    if (m.amountCents !== 0) throw new DomainError('CASH_INVALID', 'drawer open without sale has no amount');
  } else if (m.type === 'CORRECTION') {
    if (m.amountCents === 0) throw new DomainError('CASH_INVALID', 'correction must not be zero');
  } else if (m.amountCents <= 0) {
    throw new DomainError('CASH_INVALID', `${m.type} needs a positive amount`);
  }
  if (REASON_REQUIRED.includes(m.type) && !m.reason?.trim()) throw new DomainError('CASH_INVALID', `${m.type} needs a reason`);
}

export function signedAmount(m: Pick<CashMovement, 'type' | 'amountCents'>): number {
  return m.type === 'CORRECTION' ? m.amountCents : SIGN[m.type] * m.amountCents;
}

export interface CashTotals {
  openingFloatCents: number;
  salesCents: number;
  refundsCents: number;
  payInCents: number;
  payOutCents: number;
  tipOutCents: number;
  safeDropCents: number;
  correctionsCents: number;
  drawerOpensWithoutSale: number;
  /** CASH-006, ergänzt um Abschöpfung (CASH-014) und Korrekturen (CASH-009) */
  expectedCents: number;
}

export function cashTotals(openingFloatCents: number, movements: readonly CashMovement[]): CashTotals {
  if (!Number.isSafeInteger(openingFloatCents) || openingFloatCents < 0) throw new DomainError('CASH_INVALID', `invalid opening float: ${openingFloatCents}`);
  const t: CashTotals = { openingFloatCents, salesCents: 0, refundsCents: 0, payInCents: 0, payOutCents: 0, tipOutCents: 0, safeDropCents: 0, correctionsCents: 0, drawerOpensWithoutSale: 0, expectedCents: 0 };
  for (const m of movements) {
    assertMovement(m);
    switch (m.type) {
      case 'SALE': t.salesCents += m.amountCents; break;
      case 'REFUND': t.refundsCents += m.amountCents; break;
      case 'PAY_IN': t.payInCents += m.amountCents; break;
      case 'PAY_OUT': t.payOutCents += m.amountCents; break;
      case 'TIP_OUT': t.tipOutCents += m.amountCents; break;
      case 'SAFE_DROP': t.safeDropCents += m.amountCents; break;
      case 'CORRECTION': t.correctionsCents += m.amountCents; break;
      case 'DRAWER_OPEN_NO_SALE': t.drawerOpensWithoutSale += 1; break;
    }
  }
  t.expectedCents = openingFloatCents + t.salesCents - t.refundsCents + t.payInCents - t.payOutCents - t.tipOutCents - t.safeDropCents + t.correctionsCents;
  return t;
}

/** Ausgabe aus der Kasse nur bis zum erwarteten Bestand */
export function assertWithdrawal(totals: CashTotals, amountCents: number): void {
  if (amountCents > totals.expectedCents) throw new DomainError('CASH_INVALID', `not enough cash in drawer: ${totals.expectedCents} < ${amountCents}`);
}

// ---------------------------------------------------------------------------------------------
// Zählung nach Stückelung (CASH-007)
// ---------------------------------------------------------------------------------------------

/** Euro-Stückelung in Cent (Münzen und Scheine); je Mandant konfigurierbar */
export const EUR_DENOMINATIONS: readonly number[] = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

export interface CashCount {
  /** Stückelung in Cent → Anzahl */
  denominations: Record<string, number>;
  totalCents: number;
}

export function countCash(counts: Readonly<Record<string, number>>, allowed: readonly number[] = EUR_DENOMINATIONS): CashCount {
  let total = 0;
  const clean: Record<string, number> = {};
  for (const [key, n] of Object.entries(counts)) {
    const value = Number(key);
    if (!allowed.includes(value)) throw new DomainError('CASH_INVALID', `unknown denomination: ${key}`);
    if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new DomainError('CASH_INVALID', `invalid count for ${key}: ${n}`);
    if (n > 0) clean[String(value)] = n;
    total += value * n;
  }
  return { denominations: clean, totalCents: total };
}

export interface CashClosing {
  expectedCents: number;
  countedCents: number;
  /** gezählt − erwartet (negativ = Fehlbetrag) */
  differenceCents: number;
}

export function closeCash(totals: CashTotals, count: CashCount): CashClosing {
  return { expectedCents: totals.expectedCents, countedCents: count.totalCents, differenceCents: count.totalCents - totals.expectedCents };
}
