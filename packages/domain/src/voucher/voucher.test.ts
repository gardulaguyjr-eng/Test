import { describe, expect, it } from 'vitest';
import { formatVoucherCode, generateVoucherCode, isValidImportedCode, isValidVoucherCode, normalizeVoucherCode, VOUCHER_ALPHABET, voucherCheckChar, voucherLast4 } from './code.js';
import { planBlock, planCancel, planExtend, planIssue, planRedeem, planRefund, planReverseRedeem, voucherLiability, voucherValidUntil, voucherView, VoucherError, type VoucherEntry } from './ledger.js';

const AT = '2026-12-21T12:00:00.000Z';
const TODAY = '2026-12-21';
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof VoucherError) return e.code;
    throw e;
  }
  throw new Error('kein Fehler');
};
const issued = (amountCents = 5_000, validUntil = '2029-12-21'): VoucherEntry[] => [planIssue([], { type: 'ISSUE', amountCents, validUntil, at: AT, idempotencyKey: 'sale-1' }).entry];
const add = (entries: VoucherEntry[], r: { entry: VoucherEntry; created: boolean }) => (r.created ? [...entries, r.entry] : entries);

describe('[TST-061] [VOU-001] [SEC-022] Gutscheincode', () => {
  it('16 Zeichen ohne verwechselbare Zeichen, gültige Prüfziffer, Vierergruppen', () => {
    for (let i = 0; i < 500; i++) {
      const c = generateVoucherCode();
      expect(c).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16}$/);
      expect(isValidVoucherCode(c)).toBe(true);
      expect(formatVoucherCode(c)).toMatch(/^(.{4}-){3}.{4}$/);
    }
    expect(VOUCHER_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it('jeder Tippfehler und jede Vertauschung zweier Zeichen wird erkannt', () => {
    for (let k = 0; k < 50; k++) {
      const c = generateVoucherCode();
      for (let i = 0; i < c.length; i++) {
        for (const ch of VOUCHER_ALPHABET) if (ch !== c[i]) expect(isValidVoucherCode(c.slice(0, i) + ch + c.slice(i + 1))).toBe(false);
        for (let j = i + 1; j < c.length; j++) if (c[i] !== c[j]) expect(isValidVoucherCode(c.slice(0, i) + c[j] + c.slice(i + 1, j) + c[i] + c.slice(j + 1))).toBe(false);
      }
    }
  });

  it('Eingabe tolerant (klein, Leerzeichen, Bindestriche), fremde Zeichen und Längen abgewiesen', () => {
    const c = generateVoucherCode();
    expect(isValidVoucherCode(` ${formatVoucherCode(c).toLowerCase()} `)).toBe(true);
    expect(normalizeVoucherCode('ab cd-ef')).toBe('ABCDEF');
    expect(isValidVoucherCode(c.slice(0, 15))).toBe(false);
    expect(isValidVoucherCode(c.slice(0, 15) + '0')).toBe(false);
    expect(() => voucherCheckChar('ABC0')).toThrow(RangeError);
    expect(voucherLast4(formatVoucherCode(c))).toBe(c.slice(-4));
    expect(isValidImportedCode('LS-12345')).toBe(true);
    expect(isValidImportedCode('x')).toBe(false);
  });

  it('Zufall ohne Verzerrung: Bytes über der Grenze werden verworfen', () => {
    let n = 0;
    const rnd = (len: number) => Uint8Array.from({ length: len }, () => (n++ % 2 === 0 ? 255 : 2));
    const c = generateVoucherCode(rnd);
    expect(c.slice(0, 15)).toBe(VOUCHER_ALPHABET[2]!.repeat(15));
  });
});

describe('[TST-061] [VOU-005] [VOU-006] Ledger und Status', () => {
  it('Restwert ist die Summe der Buchungen; Status aus den Buchungen', () => {
    let e = issued();
    expect(voucherView(e, TODAY)).toEqual({ balanceCents: 5_000, initialCents: 5_000, redeemedCents: 0, validUntil: '2029-12-21', status: 'ACTIVE' });
    e = add(e, planRedeem(e, { amountCents: 2_000, today: TODAY, at: AT, idempotencyKey: 'pay-1' }));
    expect(voucherView(e, TODAY)).toMatchObject({ balanceCents: 3_000, redeemedCents: 2_000, status: 'ACTIVE' });
    e = add(e, planRedeem(e, { amountCents: 3_000, today: TODAY, at: AT, idempotencyKey: 'pay-2' }));
    expect(voucherView(e, TODAY)).toMatchObject({ balanceCents: 0, status: 'REDEEMED' });
    expect(voucherView([], TODAY).status).toBe('PENDING');
    expect(voucherView(issued(5_000, '2026-12-20'), TODAY).status).toBe('EXPIRED');
    expect(voucherView(issued(5_000, TODAY), TODAY).status).toBe('ACTIVE'); // gültig bis einschließlich
  });

  it('Ausgabe: Betrag und Datum geprüft, nur einmal, Import als eigene Art', () => {
    expect(err(() => planIssue([], { type: 'ISSUE', amountCents: 0, validUntil: '2029-01-01', at: AT, idempotencyKey: 'k' }))).toBe('VOUCHER_AMOUNT_INVALID');
    expect(err(() => planIssue([], { type: 'ISSUE', amountCents: 100, validUntil: '01.01.2029', at: AT, idempotencyKey: 'k' }))).toBe('VOUCHER_VALIDITY_INVALID');
    expect(err(() => planIssue(issued(), { type: 'IMPORT', amountCents: 100, validUntil: '2029-01-01', at: AT, idempotencyKey: 'k2' }))).toBe('VOUCHER_USED');
    expect(planIssue(issued(), { type: 'ISSUE', amountCents: 5_000, validUntil: '2029-12-21', at: AT, idempotencyKey: 'sale-1' }).created).toBe(false);
    expect(planIssue([], { type: 'IMPORT', amountCents: 1_234, validUntil: '2027-06-30', at: AT, idempotencyKey: 'imp' }).entry).toMatchObject({ type: 'IMPORT', amountCents: 1_234 });
  });

  it('Gültigkeit aus Laufzeit in Monaten, Monatsende beachtet', () => {
    expect(voucherValidUntil('2026-12-21', 36)).toBe('2029-12-21');
    expect(voucherValidUntil('2026-01-31', 1)).toBe('2026-02-28');
    expect(voucherValidUntil('2027-12-31', 2)).toBe('2028-02-29');
  });
});

describe('[TST-026] [VOU-007] [VOU-018] Einlösung', () => {
  it('[TST-026] doppelt gesendete Einlösung bucht genau einmal; anderer Betrag mit gleichem Schlüssel abgewiesen', () => {
    let e = issued();
    const a = planRedeem(e, { amountCents: 1_500, today: TODAY, at: AT, idempotencyKey: 'pay-1' });
    e = add(e, a);
    const b = planRedeem(e, { amountCents: 1_500, today: TODAY, at: AT, idempotencyKey: 'pay-1' });
    expect(b).toEqual({ entry: a.entry, created: false });
    expect(add(e, b)).toHaveLength(2);
    expect(err(() => planRedeem(e, { amountCents: 1_600, today: TODAY, at: AT, idempotencyKey: 'pay-1' }))).toBe('VOUCHER_IDEMPOTENCY_MISMATCH');
  });

  it('nicht mehr als der Restwert; nicht abgelaufen, gesperrt, storniert oder unbezahlt', () => {
    const e = issued();
    expect(err(() => planRedeem(e, { amountCents: 5_001, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_INSUFFICIENT');
    expect(err(() => planRedeem(e, { amountCents: -1, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_AMOUNT_INVALID');
    expect(err(() => planRedeem(issued(5_000, '2026-01-01'), { amountCents: 100, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_EXPIRED');
    expect(err(() => planRedeem([], { amountCents: 100, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_NOT_ACTIVE');
    const blocked = add(e, planBlock(e, { block: true, today: TODAY, at: AT, idempotencyKey: 'b' }));
    expect(err(() => planRedeem(blocked, { amountCents: 100, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_BLOCKED');
    const cancelled = add(e, planCancel(e, { today: TODAY, at: AT, idempotencyKey: 'c' }));
    expect(err(() => planRedeem(cancelled, { amountCents: 100, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_CANCELLED');
    const empty = add(e, planRedeem(e, { amountCents: 5_000, today: TODAY, at: AT, idempotencyKey: 'all' }));
    expect(err(() => planRedeem(empty, { amountCents: 1, today: TODAY, at: AT, idempotencyKey: 'p' }))).toBe('VOUCHER_INSUFFICIENT');
  });

  it('Aufhebung einer Einlösung genau einmal, auch nach Ablauf', () => {
    let e = add(issued(5_000, TODAY), planRedeem(issued(5_000, TODAY), { amountCents: 2_000, today: TODAY, at: AT, idempotencyKey: 'pay-1' }));
    const r = planReverseRedeem(e, { redemptionKey: 'pay-1', at: AT, idempotencyKey: 'void:pay-1' });
    expect(r.entry).toMatchObject({ type: 'REVERSE_REDEEM', amountCents: 2_000, reverses: 'pay-1' });
    e = add(e, r);
    expect(planReverseRedeem(e, { redemptionKey: 'pay-1', at: AT, idempotencyKey: 'void:pay-1' }).created).toBe(false);
    expect(err(() => planReverseRedeem(e, { redemptionKey: 'pay-1', at: AT, idempotencyKey: 'other' }))).toBe('VOUCHER_USED');
    expect(err(() => planReverseRedeem(e, { redemptionKey: 'nope', at: AT, idempotencyKey: 'x' }))).toBe('VOUCHER_REDEMPTION_NOT_FOUND');
    expect(voucherView(e, '2027-01-01')).toMatchObject({ balanceCents: 5_000, redeemedCents: 0, status: 'EXPIRED' });
  });
});

describe('[TST-061] [VOU-008] [VOU-009] [VOU-010] Verlängern, Stornieren, Erstatten, Sperren', () => {
  it('[VOU-009] Verlängerung nur nach vorn; abgelaufener Gutschein wird wieder gültig', () => {
    let e = issued(5_000, '2026-06-30');
    expect(voucherView(e, TODAY).status).toBe('EXPIRED');
    expect(err(() => planExtend(e, { validUntil: '2026-06-01', today: TODAY, at: AT, idempotencyKey: 'x' }))).toBe('VOUCHER_VALIDITY_INVALID');
    expect(err(() => planExtend(e, { validUntil: '2026-12-01', today: TODAY, at: AT, idempotencyKey: 'x' }))).toBe('VOUCHER_VALIDITY_INVALID');
    e = add(e, planExtend(e, { validUntil: '2027-06-30', today: TODAY, at: AT, idempotencyKey: 'ext-1' }));
    expect(voucherView(e, TODAY)).toMatchObject({ validUntil: '2027-06-30', status: 'ACTIVE', balanceCents: 5_000 });
    // gleicher Schlüssel: gleiche Verlängerung ⇒ keine neue Buchung, anderes Datum ⇒ Konflikt
    expect(planExtend(e, { validUntil: '2027-06-30', today: TODAY, at: AT, idempotencyKey: 'ext-1' }).created).toBe(false);
    expect(err(() => planExtend(e, { validUntil: '2028-06-30', today: TODAY, at: AT, idempotencyKey: 'ext-1' }))).toBe('VOUCHER_IDEMPOTENCY_MISMATCH');
    expect(err(() => planExtend([], { validUntil: '2030-01-01', today: TODAY, at: AT, idempotencyKey: 'y' }))).toBe('VOUCHER_NOT_ACTIVE');
  });

  it('[VOU-008] Storno nur unbenutzt; bucht den Restwert aus', () => {
    const e = issued();
    const c = planCancel(e, { today: TODAY, at: AT, idempotencyKey: 'c' });
    expect(c.entry).toMatchObject({ type: 'CANCEL', amountCents: -5_000 });
    const done = add(e, c);
    expect(voucherView(done, TODAY)).toMatchObject({ status: 'CANCELLED', balanceCents: 0 });
    expect(planCancel(done, { today: TODAY, at: AT, idempotencyKey: 'c' }).created).toBe(false);
    expect(err(() => planCancel(done, { today: TODAY, at: AT, idempotencyKey: 'c2' }))).toBe('VOUCHER_CANCELLED');
    const used = add(e, planRedeem(e, { amountCents: 100, today: TODAY, at: AT, idempotencyKey: 'p' }));
    expect(err(() => planCancel(used, { today: TODAY, at: AT, idempotencyKey: 'c' }))).toBe('VOUCHER_USED');
    expect(err(() => planCancel([], { today: TODAY, at: AT, idempotencyKey: 'c' }))).toBe('VOUCHER_NOT_ACTIVE');
    expect(err(() => planExtend(done, { validUntil: '2031-01-01', today: TODAY, at: AT, idempotencyKey: 'e' }))).toBe('VOUCHER_CANCELLED');
  });

  it('[VOU-010] Erstattung nur nach Regel, höchstens der Restwert', () => {
    const e = issued();
    expect(err(() => planRefund(e, { amountCents: 1_000, allowed: false, today: TODAY, at: AT, idempotencyKey: 'r' }))).toBe('VOUCHER_REFUND_NOT_ALLOWED');
    expect(err(() => planRefund(e, { amountCents: 6_000, allowed: true, today: TODAY, at: AT, idempotencyKey: 'r' }))).toBe('VOUCHER_INSUFFICIENT');
    expect(err(() => planRefund(e, { amountCents: 0, allowed: true, today: TODAY, at: AT, idempotencyKey: 'r' }))).toBe('VOUCHER_AMOUNT_INVALID');
    const r = add(e, planRefund(e, { amountCents: 1_000, allowed: true, today: TODAY, at: AT, idempotencyKey: 'r' }));
    expect(voucherView(r, TODAY).balanceCents).toBe(4_000);
    expect(err(() => planRefund([], { amountCents: 1, allowed: true, today: TODAY, at: AT, idempotencyKey: 'r' }))).toBe('VOUCHER_NOT_ACTIVE');
    expect(err(() => planCancel(r, { today: TODAY, at: AT, idempotencyKey: 'c' }))).toBe('VOUCHER_USED');
  });

  it('Sperren und Entsperren ändern den Wert nicht; doppelt sperren abgewiesen', () => {
    let e = issued();
    e = add(e, planBlock(e, { block: true, today: TODAY, at: AT, idempotencyKey: 'b1' }));
    expect(voucherView(e, TODAY)).toMatchObject({ status: 'BLOCKED', balanceCents: 5_000 });
    expect(err(() => planBlock(e, { block: true, today: TODAY, at: AT, idempotencyKey: 'b2' }))).toBe('VOUCHER_NOT_ACTIVE');
    e = add(e, planBlock(e, { block: false, today: TODAY, at: AT, idempotencyKey: 'u1' }));
    expect(voucherView(e, TODAY).status).toBe('ACTIVE');
    expect(err(() => planBlock([], { block: true, today: TODAY, at: AT, idempotencyKey: 'b' }))).toBe('VOUCHER_NOT_ACTIVE');
  });
});

describe('[TST-061] [VOU-015] Verbindlichkeit zum Stichtag', () => {
  it('nur Buchungen bis zum Stichtag; abgelaufene Restwerte getrennt; Reihenfolge egal', () => {
    const a = issued(5_000, '2029-12-21');
    const aLater = [...a, { type: 'REDEEM' as const, amountCents: -2_000, at: '2027-03-01T10:00:00.000Z', idempotencyKey: 'p' }];
    const b = [{ type: 'IMPORT' as const, amountCents: 1_000, at: AT, validUntil: '2026-12-31', idempotencyKey: 'i' }];
    const pending: VoucherEntry[] = [];
    const at2026 = voucherLiability([aLater, b, pending], '2026-12-31', '2026-12-31T23:59:59.999Z');
    expect(at2026).toMatchObject({ openCents: 6_000, expiredUnbookedCents: 0 });
    const at2027 = voucherLiability([b, aLater], '2027-06-30', '2027-06-30T23:59:59.999Z');
    expect(at2027).toMatchObject({ openCents: 3_000, expiredUnbookedCents: 1_000 });
    expect(at2027.rows).toEqual([{ status: 'ACTIVE', count: 1, balanceCents: 3_000 }, { status: 'EXPIRED', count: 1, balanceCents: 1_000 }]);
    expect(voucherLiability([aLater, b], '2027-06-30', '2027-06-30T23:59:59.999Z')).toEqual(at2027);
  });
});
