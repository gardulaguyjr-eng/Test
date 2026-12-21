import { describe, expect, it } from 'vitest';
import {
  DepositError,
  depositLiability,
  depositView,
  formatDepositReference,
  generateDepositReference,
  isValidDepositReference,
  normalizeDepositReference,
  planDepositApply,
  planDepositCancel,
  planDepositReceive,
  planDepositRefund,
  planDepositReverseApply,
  type DepositEntry,
  type DepositPlan,
} from './ledger.js';

const at = (h: number) => `2026-12-${String(10 + h).padStart(2, '0')}T12:00:00.000Z`;
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof DepositError) return e.code;
    throw e;
  }
  return null;
};
const add = (list: DepositEntry[], p: DepositPlan) => (p.created ? [...list, p.entry] : list);

describe('[TST-062] [DEP-008] Anzahlungs-Ledger', () => {
  it('[DEP-008] Stand nur aus Buchungen: Eingang, Teilverrechnung, Erstattung', () => {
    let e: DepositEntry[] = [];
    expect(depositView(10_000, e)).toMatchObject({ status: 'AWAITING', outstandingCents: 10_000, balanceCents: 0 });
    e = add(e, planDepositReceive(10_000, e, { amountCents: 6_000, at: at(1), idempotencyKey: 'tr-1' }));
    expect(depositView(10_000, e)).toMatchObject({ status: 'OPEN', outstandingCents: 4_000, balanceCents: 6_000 });
    e = add(e, planDepositApply(10_000, e, { amountCents: 4_000, at: at(2), idempotencyKey: 'pay-1' }));
    e = add(e, planDepositRefund(10_000, e, { amountCents: 2_000, at: at(3), idempotencyKey: 'ref-1' }));
    expect(depositView(10_000, e)).toMatchObject({ status: 'CLOSED', receivedCents: 6_000, appliedCents: 4_000, refundedCents: 2_000, balanceCents: 0 });
    expect(e.reduce((s, x) => s + x.amountCents, 0)).toBe(0);
  });

  it('[DEP-005] Verrechnung höchstens bis zum Guthaben, nur nach Eingang; idempotent über die Zahlungs-ID', () => {
    let e: DepositEntry[] = [];
    expect(code(() => planDepositApply(5_000, e, { amountCents: 100, at: at(1), idempotencyKey: 'p' }))).toBe('DEPOSIT_NOT_PAID');
    e = add(e, planDepositReceive(5_000, e, { amountCents: 5_000, at: at(1), idempotencyKey: 'tr' }));
    expect(code(() => planDepositApply(5_000, e, { amountCents: 5_001, at: at(2), idempotencyKey: 'p' }))).toBe('DEPOSIT_INSUFFICIENT');
    expect(code(() => planDepositApply(5_000, e, { amountCents: 0, at: at(2), idempotencyKey: 'p' }))).toBe('DEPOSIT_AMOUNT_INVALID');
    const first = planDepositApply(5_000, e, { amountCents: 3_000, at: at(2), idempotencyKey: 'p' });
    e = add(e, first);
    const again = planDepositApply(5_000, e, { amountCents: 3_000, at: at(3), idempotencyKey: 'p' });
    expect(again.created).toBe(false);
    expect(code(() => planDepositApply(5_000, e, { amountCents: 2_000, at: at(3), idempotencyKey: 'p' }))).toBe('DEPOSIT_IDEMPOTENCY_MISMATCH');
    expect(depositView(5_000, e).balanceCents).toBe(2_000);
  });

  it('[DEP-005] Storno der Zahlung stellt das Guthaben genau einmal wieder her', () => {
    let e: DepositEntry[] = [];
    e = add(e, planDepositReceive(5_000, e, { amountCents: 5_000, at: at(1), idempotencyKey: 'tr' }));
    e = add(e, planDepositApply(5_000, e, { amountCents: 5_000, at: at(2), idempotencyKey: 'p' }));
    expect(depositView(5_000, e).status).toBe('CLOSED');
    e = add(e, planDepositReverseApply(e, { applicationKey: 'p', at: at(3), idempotencyKey: 'reverse:p' }));
    expect(planDepositReverseApply(e, { applicationKey: 'p', at: at(4), idempotencyKey: 'reverse:p' }).created).toBe(false);
    expect(code(() => planDepositReverseApply(e, { applicationKey: 'p', at: at(4), idempotencyKey: 'reverse:p2' }))).toBe('DEPOSIT_USED');
    expect(code(() => planDepositReverseApply(e, { applicationKey: 'x', at: at(4), idempotencyKey: 'r' }))).toBe('DEPOSIT_APPLICATION_NOT_FOUND');
    expect(depositView(5_000, e)).toMatchObject({ status: 'OPEN', balanceCents: 5_000, appliedCents: 0 });
  });

  it('[DEP-006] Erstattung höchstens bis zum Guthaben; Aufheben nur ohne Eingang', () => {
    let e: DepositEntry[] = [];
    e = add(e, planDepositReceive(5_000, e, { amountCents: 3_000, at: at(1), idempotencyKey: 'tr' }));
    expect(code(() => planDepositRefund(5_000, e, { amountCents: 3_001, at: at(2), idempotencyKey: 'r' }))).toBe('DEPOSIT_INSUFFICIENT');
    expect(code(() => planDepositCancel(5_000, e, { at: at(2), idempotencyKey: 'c' }))).toBe('DEPOSIT_USED');
    let f: DepositEntry[] = [];
    f = add(f, planDepositCancel(5_000, f, { at: at(1), idempotencyKey: 'c' }));
    expect(depositView(5_000, f).status).toBe('CANCELLED');
    expect(code(() => planDepositReceive(5_000, f, { amountCents: 100, at: at(2), idempotencyKey: 'tr' }))).toBe('DEPOSIT_CANCELLED');
    expect(code(() => planDepositCancel(5_000, f, { at: at(2), idempotencyKey: 'c2' }))).toBe('DEPOSIT_CANCELLED');
    expect(planDepositCancel(5_000, f, { at: at(2), idempotencyKey: 'c' }).created).toBe(false);
  });

  it('[DEP-011] Bestand zum Stichtag ist reproduzierbar', () => {
    const a: DepositEntry[] = [
      { type: 'RECEIVE', amountCents: 5_000, at: at(1), idempotencyKey: 'a' },
      { type: 'APPLY', amountCents: -5_000, at: at(5), idempotencyKey: 'b' },
    ];
    const b: DepositEntry[] = [{ type: 'RECEIVE', amountCents: 2_000, at: at(3), idempotencyKey: 'c' }];
    const all = [{ requiredCents: 5_000, entries: a }, { requiredCents: 4_000, entries: b }, { requiredCents: 1_000, entries: [] }];
    expect(depositLiability(all, at(0))).toEqual({ count: 0, balanceCents: 0, awaitingCents: 10_000 });
    expect(depositLiability(all, at(4))).toEqual({ count: 2, balanceCents: 7_000, awaitingCents: 1_000 });
    expect(depositLiability(all, at(6))).toEqual({ count: 1, balanceCents: 2_000, awaitingCents: 1_000 });
  });
});

describe('[TST-062] [DEP-003] Zahlungsreferenz', () => {
  it('[DEP-003] Format AZ-XXXX-XXXX mit Prüfzeichen; erkennt Tippfehler und Vertauschungen', () => {
    for (let i = 0; i < 200; i++) {
      const r = generateDepositReference();
      expect(r).toMatch(/^AZ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
      expect(isValidDepositReference(r)).toBe(true);
      expect(isValidDepositReference(r.toLowerCase().replace(/-/g, ' '))).toBe(true);
      const c = normalizeDepositReference(r);
      const typo = c.slice(0, 2) + (c[2] === 'A' ? 'B' : 'A') + c.slice(3);
      expect(isValidDepositReference(typo)).toBe(false);
      if (c[3] !== c[4]) expect(isValidDepositReference(c.slice(0, 3) + c[4] + c[3] + c.slice(5))).toBe(false);
      expect(formatDepositReference(c)).toBe(r);
    }
    expect(isValidDepositReference('AZ-1234-5678')).toBe(false);
    expect(isValidDepositReference('')).toBe(false);
  });
});
