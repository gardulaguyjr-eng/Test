import { describe, expect, it } from 'vitest';
import { DomainError } from '../tax.js';
import type { InvoiceSnapshot } from '../billing/invoice.js';
import type { Order, OrderLine } from '../order/types.js';
import {
  assertMovement,
  assertPaymentAmount,
  assertWithdrawal,
  cashTender,
  cashTotals,
  closeCash,
  countCash,
  coverage,
  dayReport,
  isInFlight,
  OFFLINE_METHODS,
  refundableCents,
  signedAmount,
  statusAfterRefund,
  transitionPayment,
  voidStats,
  type CashMovement,
  type PaymentLike,
} from './index.js';

const pay = (o: Partial<PaymentLike> = {}): PaymentLike => ({ paymentId: 'p1', method: 'CASH', status: 'SUCCEEDED', amountCents: 1000, tipCents: 0, refundedCents: 0, ...o });
let mv = 0;
const m = (type: CashMovement['type'], amountCents: number, reason: string | null = null): CashMovement => ({ movementId: `m${++mv}`, type, amountCents, reason, employeeId: 'emp-anna', at: '2026-12-21T19:00:00Z' });

describe('[TST-055] [PAY-005] [PAY-008] Zustandsautomat der Zahlung', () => {
  it('erlaubte Übergänge werden angewandt', () => {
    expect(transitionPayment('CREATED', 'PENDING')).toEqual({ kind: 'apply', status: 'PENDING' });
    expect(transitionPayment('PENDING', 'UNKNOWN')).toEqual({ kind: 'apply', status: 'UNKNOWN' });
    expect(transitionPayment('UNKNOWN', 'SUCCEEDED')).toEqual({ kind: 'apply', status: 'SUCCEEDED' });
    expect(transitionPayment('SUCCEEDED', 'PARTIALLY_REFUNDED')).toEqual({ kind: 'apply', status: 'PARTIALLY_REFUNDED' });
    expect(transitionPayment('PARTIALLY_REFUNDED', 'PARTIALLY_REFUNDED')).toEqual({ kind: 'apply', status: 'PARTIALLY_REFUNDED' });
    expect(transitionPayment('PARTIALLY_REFUNDED', 'REFUNDED')).toEqual({ kind: 'apply', status: 'REFUNDED' });
  });

  it('[TST-023] verspäteter oder doppelter Webhook wird ignoriert, nie zurückgesetzt', () => {
    expect(transitionPayment('SUCCEEDED', 'SUCCEEDED')).toEqual({ kind: 'ignore', reason: 'SAME' });
    expect(transitionPayment('SUCCEEDED', 'PENDING')).toEqual({ kind: 'ignore', reason: 'STALE' });
    expect(transitionPayment('FAILED', 'PENDING')).toEqual({ kind: 'ignore', reason: 'STALE' });
    expect(transitionPayment('REFUNDED', 'SUCCEEDED')).toEqual({ kind: 'ignore', reason: 'STALE' });
    expect(transitionPayment('PARTIALLY_REFUNDED', 'SUCCEEDED')).toEqual({ kind: 'ignore', reason: 'STALE' });
  });

  it('widersprüchliche Endzustände sind ein Fehler (Klärung nötig, kein stilles Überschreiben)', () => {
    expect(() => transitionPayment('FAILED', 'SUCCEEDED')).toThrow(DomainError);
    expect(() => transitionPayment('SUCCEEDED', 'FAILED')).toThrow(/cannot go/);
    expect(() => transitionPayment('CANCELLED', 'REFUNDED')).toThrow(DomainError);
  });

  it('[PAY-015] ohne Internet nur Bar, Karte manuell und extern', () => {
    expect(OFFLINE_METHODS).toEqual(['CASH', 'CARD_MANUAL', 'EXTERNAL']);
  });
});

describe('[TST-055] [PAY-009] [PAY-010] [INV-020] Deckung, Restbetrag, Trinkgeld', () => {
  it('Teilzahlungen und Rest; Trinkgeld getrennt; offene Versuche blockieren den Abschluss', () => {
    expect(coverage(5000, [])).toMatchObject({ paidCents: 0, remainingCents: 5000, covered: false });
    const c = coverage(5000, [pay({ amountCents: 2000, tipCents: 200 }), pay({ paymentId: 'p2', method: 'CARD', amountCents: 3000, status: 'PENDING' }), pay({ paymentId: 'p3', status: 'FAILED' })]);
    expect(c).toEqual({ totalCents: 5000, paidCents: 2000, inFlightCents: 3000, remainingCents: 3000, tipCents: 200, covered: false });
    const done = coverage(5000, [pay({ amountCents: 2000 }), pay({ paymentId: 'p2', method: 'CARD', amountCents: 3000, tipCents: 500 })]);
    expect(done).toMatchObject({ covered: true, remainingCents: 0, tipCents: 500 });
    expect(isInFlight('UNKNOWN')).toBe(true);
  });

  it('Barzahlung: Rückgeld und Trinkgeld aus dem gegebenen Betrag', () => {
    expect(cashTender(4730, 5000)).toEqual({ amountCents: 4730, tipCents: 0, changeCents: 270 });
    expect(cashTender(4730, 5000, 270)).toEqual({ amountCents: 4730, tipCents: 270, changeCents: 0 });
    expect(cashTender(4730, 5000, 500)).toEqual({ amountCents: 4730, tipCents: 270, changeCents: 0 });
    expect(cashTender(4730, 2000)).toEqual({ amountCents: 2000, tipCents: 0, changeCents: 0 });
    expect(() => cashTender(4730, 0)).toThrow(DomainError);
    expect(() => cashTender(4730, -1)).toThrow(DomainError);
    expect(() => cashTender(4730, 10.5)).toThrow(DomainError);
  });

  it('Zahlungsbetrag nie über dem offenen Rest; Trinkgeld nicht negativ', () => {
    expect(() => assertPaymentAmount(1000, 1000, 0)).not.toThrow();
    expect(() => assertPaymentAmount(1000, 1001, 0)).toThrow(/exceeds/);
    expect(() => assertPaymentAmount(1000, 0, 0)).toThrow(DomainError);
    expect(() => assertPaymentAmount(1000, 500, -1)).toThrow(DomainError);
  });

  it('[PAY-011] Erstattung höchstens bis zum gezahlten Betrag inkl. Trinkgeld', () => {
    const p = pay({ method: 'CARD', amountCents: 3000, tipCents: 300 });
    expect(refundableCents(p)).toBe(3300);
    expect(statusAfterRefund(p, 1000)).toBe('PARTIALLY_REFUNDED');
    expect(statusAfterRefund(p, 3300)).toBe('REFUNDED');
    expect(refundableCents({ ...p, refundedCents: 3300, status: 'REFUNDED' })).toBe(0);
    expect(() => statusAfterRefund(p, 3301)).toThrow(DomainError);
    expect(() => statusAfterRefund(pay({ status: 'FAILED' }), 1)).toThrow(DomainError);
  });
});

describe('[TST-055] [CASH-004] [CASH-005] [CASH-006] [CASH-009] [CASH-010] [CASH-013] [CASH-014] Kassenbestand', () => {
  it('erwarteter Bestand aus allen Bewegungen', () => {
    const t = cashTotals(20000, [
      m('SALE', 4730), m('SALE', 2000), m('REFUND', 500), m('PAY_IN', 5000, 'Wechselgeld Bank'), m('PAY_OUT', 1290, 'Brot Bäckerei'),
      m('TIP_OUT', 800), m('SAFE_DROP', 10000, 'Tresor'), m('CORRECTION', -10, 'Zählfehler'), m('DRAWER_OPEN_NO_SALE', 0, 'Wechseln'),
    ]);
    expect(t).toMatchObject({ salesCents: 6730, refundsCents: 500, payInCents: 5000, payOutCents: 1290, tipOutCents: 800, safeDropCents: 10000, correctionsCents: -10, drawerOpensWithoutSale: 1 });
    expect(t.expectedCents).toBe(20000 + 6730 - 500 + 5000 - 1290 - 800 - 10000 - 10);
    expect([signedAmount(m('REFUND', 5)), signedAmount(m('CORRECTION', -5, 'x')), signedAmount(m('DRAWER_OPEN_NO_SALE', 0, 'x'))]).toEqual([-5, -5, 0]);
  });

  it('Grund ist Pflicht; ungültige Beträge abgelehnt', () => {
    expect(() => assertMovement(m('PAY_OUT', 100))).toThrow(/reason/);
    expect(() => assertMovement(m('CORRECTION', 100, ' '))).toThrow(/reason/);
    expect(() => assertMovement(m('DRAWER_OPEN_NO_SALE', 0))).toThrow(/reason/);
    expect(() => assertMovement(m('DRAWER_OPEN_NO_SALE', 5, 'x'))).toThrow(/no amount/);
    expect(() => assertMovement(m('CORRECTION', 0, 'x'))).toThrow(/zero/);
    expect(() => assertMovement(m('SALE', -1))).toThrow(/positive/);
    expect(() => assertMovement(m('SALE', 1.5))).toThrow(/integer/);
    expect(() => cashTotals(-1, [])).toThrow(DomainError);
  });

  it('Ausgabe nur bis zum Bestand', () => {
    const t = cashTotals(1000, [m('SALE', 500)]);
    expect(() => assertWithdrawal(t, 1500)).not.toThrow();
    expect(() => assertWithdrawal(t, 1501)).toThrow(/not enough cash/);
  });
});

describe('[TST-055] [CASH-007] Zählung nach Stückelung und Differenz', () => {
  it('summiert die Stückelung, meldet Fehlbetrag und Überschuss', () => {
    const c = countCash({ 5000: 2, 2000: 3, 1000: 0, 200: 4, 50: 3, 1: 7 });
    expect(c).toEqual({ denominations: { 1: 7, 50: 3, 200: 4, 2000: 3, 5000: 2 }, totalCents: 10000 + 6000 + 800 + 150 + 7 });
    const t = cashTotals(16950, []);
    expect(closeCash(t, c)).toEqual({ expectedCents: 16950, countedCents: 16957, differenceCents: 7 });
    expect(closeCash(cashTotals(17000, []), c).differenceCents).toBe(-43);
  });

  it('lehnt unbekannte Stückelung und ungültige Anzahl ab', () => {
    expect(() => countCash({ 300: 1 })).toThrow(/denomination/);
    expect(() => countCash({ 100: -1 })).toThrow(/count/);
    expect(() => countCash({ 100: 1.5 })).toThrow(/count/);
    expect(countCash({ 300: 2 }, [300]).totalCents).toBe(600);
  });
});

// ------------------------------------------------------------------ Tagesbericht
function inv(o: Partial<InvoiceSnapshot> & { gross: number; rate?: number; tax?: number }): InvoiceSnapshot {
  const { gross, rate = 300, tax = Math.round((gross * rate) / (10000 + rate)), ...rest } = o;
  return {
    schemaVersion: 1, invoiceId: 'i', type: 'RECEIPT', number: null, sequenceId: 'seq-r', sequenceNo: null, training: false, tenantId: 'ten', locationId: 'loc-1',
    businessDate: '2026-12-21', issuedAt: '2026-12-21T20:00:00Z', issuedBy: 'emp-anna', deviceId: 'tab-1', locale: 'fr',
    order: { orderId: 'o1', number: 1, serviceType: 'TABLE', tableIds: ['t1'], guestCount: 2 }, saleContext: 'DINE_IN', splitMode: 'ITEMS', splitPart: null, corrects: null,
    issuer: { name: 'Demo', addressLines: [], vatNumber: null, extra: {} }, customer: null,
    lines: [{ lineId: 'l', kind: 'ITEM', name: 'x', details: [], quantity: { num: 1, den: 1 }, fraction: { num: 1, den: 1 }, unitPriceCents: gross, grossBeforeDiscountCents: gross, discountCents: 0, grossCents: gross, taxes: [{ taxClassId: 'k', rateBp: rate, grossCents: gross }] }],
    taxRounding: 'PER_RATE', taxSummary: [{ rateBp: rate, grossCents: gross, netCents: gross - tax, taxCents: tax }], totalGrossCents: gross, totalNetCents: gross - tax, totalTaxCents: tax,
    payments: [], tipCents: 0, previousHash: null, ...rest,
  };
}

describe('[TST-055] [CASH-008] [CASH-012] [INV-017] X-/Z-Bericht', () => {
  it('fasst Umsatz je Satz, Zahlungsarten, Gutschriften, Rabatte, Trinkgeld, Kasse, Gäste und Nummern zusammen', () => {
    const invoices = [
      inv({ invoiceId: 'a', number: 'R-0001', sequenceNo: 1, gross: 3700, payments: [{ paymentId: 'p1', method: 'CASH', amountCents: 3700, tipCents: 300, reference: null }] }),
      inv({ invoiceId: 'b', number: 'R-0002', sequenceNo: 2, gross: 2400, rate: 1700, order: { orderId: 'o2', number: 2, serviceType: 'TABLE', tableIds: ['t2'], guestCount: 3 }, payments: [{ paymentId: 'p2', method: 'CARD', amountCents: 2400, tipCents: 0, reference: 'x' }] }),
      // zweiter Teilbeleg derselben Bestellung: Gäste nicht doppelt
      inv({ invoiceId: 'c', number: 'R-0003', sequenceNo: 3, gross: 1000, order: { orderId: 'o2', number: 2, serviceType: 'TABLE', tableIds: ['t2'], guestCount: 3 }, payments: [{ paymentId: 'p3', method: 'CARD', amountCents: 1000, tipCents: 100, reference: 'y' }] }),
      inv({ invoiceId: 'd', type: 'CREDIT_NOTE', sequenceId: 'seq-c', number: 'G-0001', sequenceNo: 1, gross: -1000, tax: -29 }),
      inv({ invoiceId: 'e', training: true, gross: 99999 }),
      inv({ invoiceId: 'f', businessDate: '2026-12-20', gross: 5000 }),
    ];
    invoices[0]!.lines[0]!.discountCents = 150;
    const r = dayReport({
      businessDate: '2026-12-21', locationId: 'loc-1', invoices,
      refunds: [{ method: 'CASH', amountCents: 1000 }],
      voids: { voidedUnits: 2, voidedCents: 900, returnedUnits: 1, returnedCents: 450 },
      sessions: [{ cashSessionId: 's1', registerId: 'r1', expectedCents: 22700, countedCents: 22650, differenceCents: -50 }],
    });
    expect(r).toMatchObject({
      invoiceCount: 3, creditNoteCount: 1, grossSalesCents: 7100, creditNotesCents: 1000, netSalesCents: 6100, discountCents: 150, tipCents: 400,
      cashDifferenceCents: -50, guestCount: 5, ordersWithInvoice: 2,
      voids: { voidedUnits: 2, voidedCents: 900, returnedUnits: 1, returnedCents: 450 },
    });
    expect(r.numberRanges).toEqual([
      { sequenceId: 'seq-c', first: 'G-0001', last: 'G-0001', count: 1 },
      { sequenceId: 'seq-r', first: 'R-0001', last: 'R-0003', count: 3 },
    ]);
    expect(r.taxSummary).toEqual([
      { rateBp: 300, grossCents: 3700 + 1000 - 1000, netCents: 3700 - 108 + 1000 - 29 - (1000 - 29), taxCents: 108 + 29 - 29 },
      { rateBp: 1700, grossCents: 2400, netCents: 2400 - 349, taxCents: 349 },
    ]);
    expect(r.payments).toEqual([
      { method: 'CARD', count: 2, amountCents: 3400, tipCents: 100 },
      { method: 'CASH', count: 1, amountCents: 3700, tipCents: 300 },
    ]);
    expect(r.refunds).toEqual([{ method: 'CASH', count: 1, amountCents: 1000 }]);
  });

  it('[RPT-009] gleiche Grunddaten in anderer Reihenfolge → gleicher Bericht', () => {
    const a = inv({ invoiceId: 'a', number: 'R-0001', sequenceNo: 1, gross: 100 });
    const b = inv({ invoiceId: 'b', number: 'R-0002', sequenceNo: 2, gross: 200, order: { orderId: 'o9', number: 9, serviceType: 'COUNTER', tableIds: [], guestCount: null } });
    const base = { businessDate: '2026-12-21', locationId: 'loc-1', refunds: [], voids: { voidedUnits: 0, voidedCents: 0, returnedUnits: 0, returnedCents: 0 }, sessions: [] };
    expect(dayReport({ ...base, invoices: [b, a] })).toEqual(dayReport({ ...base, invoices: [a, b] }));
    expect(dayReport({ ...base, invoices: [b, a] }).guestCount).toBe(2);
  });

  it('Stornos und Retouren aus den Bestellungen', () => {
    const l = (o: Partial<OrderLine>): OrderLine => ({
      lineId: 'l', product: { productId: 'p', variantId: null, sku: null, name: 'x', kitchenName: 'x', taxClassId: 'k', stationId: null, allergenKeys: [], unitPriceCents: 450, priceListId: null, openItem: false, manualPrice: false },
      quantity: 3, modifiers: [{ optionId: 'm', groupId: 'g', name: 'Sirup', kitchenName: 'SIRUP', priceDeltaCents: 50, quantity: 1, allergenKeys: [] }], note: null, kitchenNote: null, seat: null, courseId: null,
      kitchen: 'SENT', components: null, voidedQuantity: 0, returnedQuantity: 0, discount: null, addedBy: 'e', addedAt: 'x', sentAt: null, ...o,
    });
    const order = { lines: [l({ voidedQuantity: 2 }), l({ lineId: 'l2', returnedQuantity: 1 })] } as unknown as Order;
    expect(voidStats([order])).toEqual({ voidedUnits: 2, voidedCents: 1000, returnedUnits: 1, returnedCents: 500 });
  });
});
