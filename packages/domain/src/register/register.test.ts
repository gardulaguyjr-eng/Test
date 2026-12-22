import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../billing/canonical.js';
import type { InvoiceSnapshot } from '../billing/invoice.js';
import { sha256Hex } from '../billing/sha256.js';
import type { Command, CommandEnvelope, NewLine } from '../order/commands.js';
import { applyCommand, createLocationState, type ApplyContext, type Authorizer } from '../order/machine.js';
import type { DomainEvent, LocationState } from '../order/types.js';
import { cardWork, formatInvoiceNumber, invoiceHash, orderBillingState, pendingCardRefundCents, SYSTEM_COMMAND_TYPES, voucherSaleWork, depositWork, voucherWork } from './machine.js';
import type { FinanceStamp } from './types.js';

// ------------------------------------------------------------------ Hilfen (fiktive Daten)
type Grants = Record<string, { maxDiscountBp?: number; maxAmountCents?: number; ownOnly?: boolean; withinMinutes?: number }>;
const auth = (g: Grants): Authorizer => ({ has: (k) => k in g, constraintsFor: (k) => (k in g ? g[k]! : null) });
const SERVICE = auth({ 'voucher.sell': {}, 'order.create': {}, 'order.edit': {}, 'order.cancel': { ownOnly: true, withinMinutes: 5 }, 'payment.create': {}, 'invoice.issue': {}, 'invoice.reprint': {}, 'cash.session.open': { ownOnly: true }, 'cash.movement.create': { ownOnly: true } });
const MANAGER = auth({
  'order.create': {}, 'order.edit': {}, 'order.cancel': {}, 'payment.create': {}, 'invoice.issue': {}, 'invoice.reprint': {}, 'invoice.correct': {},
  'payment.refund': { maxAmountCents: 50_000 }, 'cash.session.open': {}, 'cash.movement.create': {}, 'cash.session.close': {}, 'cash.drawer.open': {},
});
const KITCHEN = auth({});

const TENANT = '00000000-0000-4000-8000-0000000000a1';
const SEQ = { RECEIPT: { sequenceId: 'seq-r', prefix: 'R-' }, INVOICE: { sequenceId: 'seq-f', prefix: 'F-' }, CREDIT_NOTE: { sequenceId: 'seq-g', prefix: 'G-' } };
const STAMP: FinanceStamp = {
  tenantId: TENANT, businessDate: '2026-12-21', registerId: 'reg-1', training: false, locale: 'fr', taxRounding: 'PER_RATE',
  rates: { 'tax-food': 300, 'tax-bev': 1700 },
  issuer: { name: 'Restaurant Démo SARL', addressLines: ['1, rue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU00000000', extra: {} },
  sequences: SEQ, tableAfterClose: 'CLEANING',
};

let n = 0;
const T0 = Date.parse('2026-12-21T18:00:00Z');
function env(command: Command, o: { stamp?: Partial<FinanceStamp> | null; approvedBy?: string | null; actorId?: string } = {}): CommandEnvelope {
  n++;
  const stamp = o.stamp === null ? undefined : { ...STAMP, ...o.stamp };
  return { eventId: `ev-${n}`, schemaVersion: 1, issuedAt: new Date(T0 + n * 1000).toISOString(), deviceId: 'tab-1', actorId: o.actorId ?? 'emp-anna', approvedBy: o.approvedBy ?? null, command, ...(stamp ? { stamp } : {}) };
}
interface Step { state: LocationState; events: DomainEvent[] }
function ok(state: LocationState, command: Command, ctx: ApplyContext = { actor: SERVICE }, o: Parameters<typeof env>[1] = {}): Step {
  const r = applyCommand(state, env(command, o), ctx);
  if (!r.ok) throw new Error(`abgelehnt: ${JSON.stringify(r.error)}`);
  return r;
}
function no(state: LocationState, command: Command, ctx: ApplyContext = { actor: SERVICE }, o: Parameters<typeof env>[1] = {}) {
  const r = applyCommand(state, env(command, o), ctx);
  if (r.ok) throw new Error('unerwartet angenommen');
  return r.error;
}
const product = (o: Partial<NewLine['product']> = {}): NewLine['product'] => ({
  productId: 'p-burger', variantId: null, sku: 'DEMO-BURGER', name: 'Burger Démo', kitchenName: 'BURGER', taxClassId: 'tax-food', stationId: 'st-kitchen',
  allergenKeys: [], unitPriceCents: 1850, priceListId: null, openItem: false, manualPrice: false, ...o,
});
const line = (lineId: string, o: Partial<NewLine> = {}): NewLine => ({ lineId, product: product(), quantity: 1, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null, ...o });
const beer = (lineId: string, o: Partial<NewLine> = {}) => line(lineId, { product: product({ productId: 'p-beer', name: 'Bière', kitchenName: 'BIÈRE', taxClassId: 'tax-bev', unitPriceCents: 450 }), ...o });
const invoices = (events: DomainEvent[]) => events.flatMap((e) => (e.type === 'invoice.issued' ? [e] : []));

/** Tisch t4: 2 Burger (Platz 1, 2) und 2 Bier = 46,00 €; Kasse reg-1 mit 100 € Wechselgeld */
function table(): LocationState {
  let s = createLocationState('loc-1', ['t1', 't4']);
  s = ok(s, { type: 'cash.open', cashSessionId: 'cs-1', openingFloatCents: 10_000 }).state;
  s = ok(s, { type: 'order.open', orderId: 'o1', serviceType: 'TABLE', tableIds: ['t4'], guestCount: 2, customerName: null, pickupAt: null }).state;
  s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1', { seat: 1 }) }).state;
  s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l2', { seat: 2 }) }).state;
  s = ok(s, { type: 'order.addLine', orderId: 'o1', line: beer('l3', { quantity: 2 }) }).state;
  return ok(s, { type: 'order.send', orderId: 'o1', sendId: 'send-1', lineIds: null }).state;
}
function paidAll(s = table()): { s: LocationState; invoice: InvoiceSnapshot; hash: string; events: DomainEvent[] } {
  s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
  s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 5_000, tipCents: 200, reference: null }).state;
  const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
  const [issued] = invoices(r.events);
  return { s: r.state, invoice: issued!.invoice, hash: issued!.hash, events: r.events };
}

// ------------------------------------------------------------------ Tests
describe('[TST-056] [INV-009] SHA-256 und Prüfwert', () => {
  it('[INV-009] reine SHA-256 stimmt mit node:crypto überein (ASCII, Umlaute, Emoji, Blockgrenzen)', () => {
    const inputs = ['', 'abc', 'Gutschrift für Café Démo – Œuf', '🍔'.repeat(17), 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)];
    for (const i of inputs) expect(sha256Hex(i)).toBe(createHash('sha256').update(i, 'utf8').digest('hex'));
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('[INV-004] Belegnummer mit Präfix und sechs Stellen', () => {
    expect(formatInvoiceNumber('R-', 1)).toBe('R-000001');
    expect(formatInvoiceNumber('', 1234567)).toBe('1234567');
  });
});

describe('[TST-056] [INV-001] [INV-004] [INV-020] [CASH-004] [PRT-014] Beleg ausstellen und bar bezahlen', () => {
  it('[INV-001] [INV-002] ganze Rechnung, Barzahlung mit Rückgeld und Trinkgeld, fortlaufende Nummer, Prüfwert', () => {
    const { s, invoice, hash, events } = paidAll();
    expect(invoice).toMatchObject({ type: 'RECEIPT', number: 'R-000001', sequenceNo: 1, previousHash: null, totalGrossCents: 4_600, tipCents: 200, businessDate: '2026-12-21', locationId: 'loc-1', tenantId: TENANT, saleContext: 'DINE_IN' });
    expect(invoice.taxSummary).toEqual([
      { rateBp: 300, grossCents: 3_700, netCents: 3_592, taxCents: 108 },
      { rateBp: 1700, grossCents: 900, netCents: 769, taxCents: 131 },
    ]);
    expect(invoice.payments).toEqual([{ paymentId: 'pay-1', method: 'CASH', amountCents: 4_600, tipCents: 200, reference: null }]);
    expect(hash).toBe(invoiceHash(invoice));
    expect(hash).toBe(createHash('sha256').update(canonicalJson(invoice)).digest('hex'));
    expect(s.register!.sequences['seq-r']).toEqual({ next: 2, lastHash: hash });
    expect(events.some((e) => e.type === 'receipt.print' && e.kind === 'INVOICE' && e.invoiceId === 'inv-1')).toBe(true);
    // Rückgeld 2,00 €; in der Kasse: Betrag + Trinkgeld (CASH-004)
    const bill = s.register!.bills.b1!;
    expect(bill.payments[0]).toMatchObject({ amountCents: 4_600, tipCents: 200, changeCents: 200, givenCents: 5_000, cashSessionId: 'cs-1' });
    expect(s.register!.cashSessions['cs-1']!.movements).toEqual([expect.objectContaining({ type: 'SALE', amountCents: 4_800 })]);
  });

  it('[PRT-014] Barzahlung öffnet die Schublade der Kasse; Kassensitzung ist Pflicht (CASH-001)', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    const r = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 1_000, tipCents: 0, reference: null });
    expect(r.events).toContainEqual({ type: 'drawer.kick', registerId: 'reg-1' });
    expect(no(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-2', method: 'CASH', amountCents: 0, givenCents: 1_000, tipCents: 0, reference: null }, undefined, { stamp: { registerId: 'reg-2' } })).toMatchObject({ code: 'CASH_SESSION_REQUIRED' });
  });

  it('[INV-020] Beleg erst bei vollständiger Deckung; Teilzahlungen bar und manuell', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    expect(no(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null })).toMatchObject({ code: 'BILL_NOT_COVERED', details: { totalCents: 4_600, paidCents: 0 } });
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 2_000, tipCents: 0, reference: null }).state;
    // Überzahlung bei Karte nicht möglich
    expect(no(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-2', method: 'CARD_MANUAL', amountCents: 2_601, givenCents: null, tipCents: 0, reference: 'T-1' })).toMatchObject({ code: 'VALIDATION' });
    const r = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-2', method: 'CARD_MANUAL', amountCents: 2_600, givenCents: null, tipCents: 300, reference: 'T-1' });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'payment.manual' }) }));
    s = ok(r.state, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null }).state;
    expect(s.register!.bills.b1!.status).toBe('ISSUED');
    expect(no(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-3', method: 'CASH', amountCents: 0, givenCents: 100, tipCents: 0, reference: null })).toMatchObject({ code: 'BILL_NOT_OPEN' });
  });

  it('[INV-020] integrierte Karte nicht über payment.add, nur über payment.card.start', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    expect(no(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CARD' as 'CASH', amountCents: 100, givenCents: null, tipCents: 0, reference: null })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });

  it('[INV-005] Firmenrechnung mit Kunde im eigenen Nummernkreis; zweiter Beleg verkettet', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'SEAT', seat: 1 } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'EXTERNAL', amountCents: 1_850, givenCents: null, tipCents: 0, reference: 'Demo' }).state;
    const customer = { name: 'Firma Beispiel SA', addressLines: ['2, place Démo'], vatNumber: 'LU11111111', extra: {} };
    const a = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer });
    expect(invoices(a.events)[0]!.invoice).toMatchObject({ type: 'INVOICE', number: 'F-000001', customer });
    s = ok(a.state, { type: 'bill.open', orderId: 'o1', billId: 'b2', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b2', paymentId: 'pay-2', method: 'CASH', amountCents: 0, givenCents: 2_750, tipCents: 0, reference: null }).state;
    const b = ok(s, { type: 'bill.issue', billId: 'b2', invoiceId: 'inv-2', customer: null });
    expect(invoices(b.events)[0]!.invoice).toMatchObject({ number: 'R-000001', previousHash: null, totalGrossCents: 2_750 });
    s = b.state;
    expect(orderBillingState(s, 'o1').fullyBilled).toBe(true);
  });
  it('[INV-006] [INV-007] [PRT-015] Pflichtangaben der Vorlage: ohne Anschrift keine Firmenrechnung, keine Nummer verbraucht', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'EXTERNAL', amountCents: 4_600, givenCents: null, tipCents: 0, reference: 'Demo' }).state;
    const noAddress = { name: 'Firma Beispiel SA', addressLines: ['  '], vatNumber: null, extra: {} };
    expect(no(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: noAddress })).toMatchObject({ code: 'INVOICE_FIELDS_MISSING', details: { party: 'customer', fields: ['address'] } });
    // Vorlage verlangt zusätzlich MwSt.-Nummer und RCS-Nummer des Kunden
    const rules = { issuer: ['name' as const], customer: ['name' as const, 'address' as const, 'vatNumber' as const, 'extra.rcs' as const] };
    const partial = { ...noAddress, addressLines: ['2, place Démo'] };
    expect(no(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: partial }, undefined, { stamp: { invoiceRules: rules } })).toMatchObject({ details: { fields: ['vatNumber', 'extra.rcs'] } });
    const full = { ...partial, vatNumber: 'LU11111111', extra: { rcs: 'B000000' } };
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: full }, undefined, { stamp: { invoiceRules: rules } });
    // die abgelehnten Versuche haben keine Nummer verbraucht (INV-004)
    expect(invoices(r.events)[0]!.invoice).toMatchObject({ number: 'F-000001', customer: full });
  });
  it('[INV-006] Aussteller ohne MwSt.-Nummer: kein Beleg, auch kein Kassenbon', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 5_000, tipCents: 0, reference: null }).state;
    const issuer = { ...STAMP.issuer, vatNumber: null };
    expect(no(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null }, undefined, { stamp: { issuer } })).toMatchObject({ code: 'INVOICE_FIELDS_MISSING', details: { party: 'issuer', fields: ['vatNumber'] } });
  });
  it('[I18N-007] [INV-015] Belegsprache je Beleg wählbar, sonst die des Standorts', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 5_000, tipCents: 0, reference: null }).state;
    const de = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null, locale: 'de' });
    expect(invoices(de.events)[0]!.invoice.locale).toBe('de');
    const std = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
    expect(invoices(std.events)[0]!.invoice.locale).toBe(STAMP.locale);
  });
});

describe('[TST-056] [INV-003] Teilen in Teilbelegen', () => {
  it('[INV-003] gleichmäßig auf 3 Personen: 15,34 + 15,33 + 15,33, Summe exakt', () => {
    let s = table();
    const amounts: number[] = [];
    for (let i = 1; i <= 3; i++) {
      s = ok(s, { type: 'bill.open', orderId: 'o1', billId: `b${i}`, split: { kind: 'EQUAL', index: i, of: 3 } }).state;
      const bill = s.register!.bills[`b${i}`]!;
      amounts.push(bill.part.mode === 'AMOUNT' ? bill.part.grossCents : -1);
      s = ok(s, { type: 'payment.add', billId: `b${i}`, paymentId: `pay-${i}`, method: 'CASH', amountCents: 0, givenCents: 2_000, tipCents: 0, reference: null }).state;
      const r = ok(s, { type: 'bill.issue', billId: `b${i}`, invoiceId: `inv-${i}`, customer: null });
      expect(invoices(r.events)[0]!.invoice).toMatchObject({ number: `R-00000${i}`, splitPart: { index: i, of: 3 }, splitMode: 'AMOUNT' });
      s = r.state;
    }
    expect(amounts).toEqual([1_534, 1_533, 1_533]);
    expect(orderBillingState(s, 'o1').openCents).toBe(0);
    const r = ok(s, { type: 'order.close', orderId: 'o1' });
    expect(r.state.orders.o1!.status).toBe('CLOSED');
    expect(r.state.tables.t4).toMatchObject({ status: 'CLEANING', orderIds: [] });
  });

  it('[INV-003] offener Entwurf reserviert seinen Anteil; Abbruch gibt ihn frei', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ITEMS', lines: [{ lineId: 'l1' }] } }).state;
    expect(no(s, { type: 'bill.open', orderId: 'o1', billId: 'b2', split: { kind: 'ITEMS', lines: [{ lineId: 'l1' }] } })).toMatchObject({ code: 'VALIDATION', details: { domainCode: 'SPLIT_INVALID' } });
    expect(no(s, { type: 'bill.cancel', billId: 'b1', reason: '  ' })).toMatchObject({ code: 'VALIDATION' });
    const r = ok(s, { type: 'bill.cancel', billId: 'b1', reason: 'falsch gewählt' });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'bill.cancelled' }) }));
    ok(r.state, { type: 'bill.open', orderId: 'o1', billId: 'b2', split: { kind: 'ITEMS', lines: [{ lineId: 'l1' }] } });
  });

  it('[PAY-009] Entwurf mit Zahlung lässt sich erst nach Rücknahme der Zahlung abbrechen; Rücknahme braucht Freigabe', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 1_000, tipCents: 0, reference: null }).state;
    expect(no(s, { type: 'bill.cancel', billId: 'b1', reason: 'Gast geht' })).toMatchObject({ code: 'BILL_HAS_PAYMENTS' });
    expect(no(s, { type: 'payment.void', paymentId: 'pay-1', reason: 'Fehleingabe' })).toMatchObject({ code: 'FORBIDDEN' });
    const r = ok(s, { type: 'payment.void', paymentId: 'pay-1', reason: 'Fehleingabe' }, { actor: SERVICE, approver: MANAGER }, { approvedBy: 'emp-mgr' });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'payment.voided', approvedBy: 'emp-mgr' }) }));
    const session = r.state.register!.cashSessions['cs-1']!;
    expect(session.movements.map((m) => [m.type, m.amountCents])).toEqual([['SALE', 1_000], ['REFUND', 1_000]]);
    ok(r.state, { type: 'bill.cancel', billId: 'b1', reason: 'Gast geht' });
  });

  it('[POS-024] Tisch schließen erst nach vollständiger Abrechnung; danach direkt „frei“ wenn so eingestellt', () => {
    let s = table();
    expect(no(s, { type: 'order.close', orderId: 'o1' })).toMatchObject({ code: 'ORDER_NOT_SETTLED' });
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'SEAT', seat: 1 } }).state;
    expect(no(s, { type: 'order.close', orderId: 'o1' })).toMatchObject({ code: 'ORDER_NOT_SETTLED', details: { openBills: ['b1'] } });
    const { s: paid } = paidAll();
    const r = ok(paid, { type: 'order.close', orderId: 'o1' }, undefined, { stamp: { tableAfterClose: 'FREE' } });
    expect(r.state.tables.t4!.status).toBe('FREE');
    expect(no(r.state, { type: 'order.addLine', orderId: 'o1', line: line('l9') })).toMatchObject({ code: 'ORDER_NOT_OPEN' });
  });

  it('[POS-024] Bestellung ohne wirksame Positionen schließt ohne Beleg', () => {
    let s = createLocationState('loc-1', ['t4']);
    s = ok(s, { type: 'order.open', orderId: 'o1', serviceType: 'TABLE', tableIds: ['t4'], guestCount: 2, customerName: null, pickupAt: null }).state;
    expect(ok(s, { type: 'order.close', orderId: 'o1' }).state.orders.o1!.status).toBe('CLOSED');
  });
});

describe('[TST-056] [OFF-008] Abrechnung sperrt Änderungen', () => {
  it('abgerechnete Positionen und Bestellrabatt sind gesperrt, andere Positionen nicht', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ITEMS', lines: [{ lineId: 'l1' }] } }).state;
    const mgr = { actor: MANAGER };
    expect(no(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'x' }, mgr)).toMatchObject({ code: 'ORDER_IN_BILLING' });
    expect(no(s, { type: 'order.setDiscount', orderId: 'o1', discount: { kind: 'PERCENT', bp: 1000 }, reason: 'x' }, mgr)).toMatchObject({ code: 'ORDER_IN_BILLING' });
    expect(no(s, { type: 'order.cancel', orderId: 'o1', reason: 'x' }, mgr)).toMatchObject({ code: 'ORDER_IN_BILLING' });
    ok(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l3', quantity: 1, reason: 'falsch' }, mgr);
    ok(s, { type: 'order.addLine', orderId: 'o1', line: beer('l4') });
    // Teilung nach Betrag deckt alle Positionen anteilig: dann ist jede Position gesperrt
    let a = table();
    a = ok(a, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'AMOUNT', amountCents: 1_000 } }).state;
    expect(no(a, { type: 'order.voidLine', orderId: 'o1', lineId: 'l3', quantity: 1, reason: 'x' }, mgr)).toMatchObject({ code: 'ORDER_IN_BILLING' });
  });

  it('[TBL-007] Tisch während einer Teilzahlung verschieben: Zahlungen bleiben an der Bestellung (Szenario 8)', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'SEAT', seat: 1 } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 1_850, tipCents: 0, reference: null }).state;
    s = ok(s, { type: 'order.move', orderId: 'o1', toTableIds: ['t1'] }).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
    expect(invoices(r.events)[0]!.invoice.order).toMatchObject({ tableIds: ['t1'] });
    expect(r.state.tables.t4!.status).toBe('CLEANING');
  });
});

describe('[TST-056] [INV-010] [INV-011] [INV-012] [INV-013] Gutschrift, Duplikat', () => {
  it('[INV-010] [INV-013] volle Gutschrift mit Bar-Erstattung: eigener Nummernkreis, Verweis, Kasse, Audit', () => {
    const { s, invoice } = paidAll();
    const cmd: Command = { type: 'invoice.credit', originalInvoiceId: 'inv-1', invoiceId: 'cn-1', selection: { kind: 'FULL' }, reason: 'Reklamation', refund: { paymentId: 'ref-1', method: 'CASH' } };
    expect(no(s, cmd, { actor: SERVICE }, { stamp: { original: invoice, previousCredits: [] } })).toMatchObject({ code: 'FORBIDDEN' });
    const r = ok(s, cmd, { actor: MANAGER }, { stamp: { original: invoice, previousCredits: [], businessDate: '2026-12-22' } });
    const cn = invoices(r.events)[0]!.invoice;
    expect(cn).toMatchObject({ type: 'CREDIT_NOTE', number: 'G-000001', totalGrossCents: -4_600, corrects: { invoiceId: 'inv-1', number: 'R-000001' }, businessDate: '2026-12-22' });
    expect(cn.payments).toEqual([{ paymentId: 'ref-1', method: 'CASH', amountCents: -4_600, tipCents: 0, reference: null }]);
    expect(r.state.register!.invoices['inv-1']!.credits).toEqual(['cn-1']);
    expect(r.state.register!.cashSessions['cs-1']!.movements.at(-1)).toMatchObject({ type: 'REFUND', amountCents: 4_600 });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'invoice.credited', reason: 'Reklamation' }) }));
    // vollständig gutgeschrieben: keine weitere Gutschrift
    expect(no(r.state, { ...cmd, invoiceId: 'cn-2', refund: null }, { actor: MANAGER }, { stamp: { original: invoice, previousCredits: [cn] } })).toMatchObject({ code: 'VALIDATION' });
  });

  it('[INV-011] Teilgutschrift einer Position, danach Rest; vorige Gutschriften müssen vollständig sein', () => {
    const { s, invoice } = paidAll();
    const a = ok(s, { type: 'invoice.credit', originalInvoiceId: 'inv-1', invoiceId: 'cn-1', selection: { kind: 'LINES', lines: [{ index: 2, fraction: { num: 1, den: 2 } }] }, reason: 'ein Bier zu viel', refund: null }, { actor: MANAGER }, { stamp: { original: invoice } });
    const cn1 = invoices(a.events)[0]!.invoice;
    expect(cn1.totalGrossCents).toBe(-450);
    const full: Command = { type: 'invoice.credit', originalInvoiceId: 'inv-1', invoiceId: 'cn-2', selection: { kind: 'FULL' }, reason: 'Rest', refund: null };
    expect(no(a.state, full, { actor: MANAGER }, { stamp: { original: invoice, previousCredits: [] } })).toMatchObject({ code: 'INVOICE_MISMATCH', details: { field: 'previousCredits' } });
    const b = ok(a.state, full, { actor: MANAGER }, { stamp: { original: invoice, previousCredits: [cn1] } });
    expect(invoices(b.events)[0]!.invoice).toMatchObject({ number: 'G-000002', totalGrossCents: -4_150 });
  });

  it('[INV-009] verändertes Original wird erkannt', () => {
    const { s, invoice } = paidAll();
    const forged = { ...invoice, totalGrossCents: 9_999 };
    expect(no(s, { type: 'invoice.credit', originalInvoiceId: 'inv-1', invoiceId: 'cn-1', selection: { kind: 'FULL' }, reason: 'x', refund: null }, { actor: MANAGER }, { stamp: { original: forged } })).toMatchObject({ code: 'INVOICE_MISMATCH' });
    expect(no(s, { type: 'invoice.duplicate', invoiceId: 'inv-1' }, undefined, { stamp: { original: forged } })).toMatchObject({ code: 'INVOICE_MISMATCH' });
  });

  it('[INV-009] Duplikat mit laufender Nummer und Audit', () => {
    const { s, invoice } = paidAll();
    const a = ok(s, { type: 'invoice.duplicate', invoiceId: 'inv-1' }, undefined, { stamp: { original: invoice } });
    expect(a.events).toContainEqual(expect.objectContaining({ type: 'receipt.print', kind: 'DUPLICATE', copyNo: 1 }));
    const b = ok(a.state, { type: 'invoice.duplicate', invoiceId: 'inv-1' }, undefined, { stamp: { original: invoice } });
    expect(b.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'invoice.reprinted', after: { number: 'R-000001', copyNo: 2 } }) }));
    expect(no(s, { type: 'invoice.duplicate', invoiceId: 'inv-1' }, { actor: KITCHEN }, { stamp: { original: invoice } })).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('[PRT-013] Zwischenrechnung ohne Nummer, gezählt und protokolliert', () => {
    const s = table();
    const r = ok(s, { type: 'bill.provisional', orderId: 'o1' });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'receipt.print', kind: 'PROVISIONAL', provisional: expect.objectContaining({ count: 1, totalCents: 4_600, openCents: 4_600 }) }));
    expect(r.state.register!.sequences).toEqual({});
  });
});

describe('[TST-056] [INV-017] Schulungsmodus', () => {
  it('[INV-017] ohne Nummer, ohne Kette, ohne Kassensitzung', () => {
    let s = createLocationState('loc-1', ['t4']);
    const train = { stamp: { training: true } };
    s = ok(s, { type: 'order.open', orderId: 'o1', serviceType: 'TABLE', tableIds: ['t4'], guestCount: 1, customerName: null, pickupAt: null }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 2_000, tipCents: 0, reference: null }, undefined, train).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-t', customer: null }, undefined, train);
    expect(invoices(r.events)[0]!.invoice).toMatchObject({ training: true, number: null, sequenceId: null, previousHash: null });
    expect(r.state.register!.sequences).toEqual({});
    expect(no(createLocationState('loc-1', []), { type: 'cash.open', cashSessionId: 'cs-t', openingFloatCents: 0 }, undefined, train)).toMatchObject({ code: 'VALIDATION' });
  });
});

describe('[TST-056] [CASH-001] [CASH-005] [CASH-006] [CASH-007] [CASH-010] Kassensitzung', () => {
  it('[CASH-001] eine offene Sitzung je Kasse; Fakten der Bridge sind Pflicht', () => {
    const s = table();
    expect(no(s, { type: 'cash.open', cashSessionId: 'cs-2', openingFloatCents: 0 })).toMatchObject({ code: 'CASH_SESSION_OPEN' });
    expect(no(s, { type: 'cash.open', cashSessionId: 'cs-2', openingFloatCents: 0 }, undefined, { stamp: null })).toMatchObject({ code: 'STAMP_MISSING' });
    ok(s, { type: 'cash.open', cashSessionId: 'cs-2', openingFloatCents: 0 }, undefined, { stamp: { registerId: 'reg-2' } });
  });

  it('[CASH-005] [CASH-006] [CASH-010] Einlage, Ausgabe, Abschöpfung, Schublade ohne Verkauf; erwarteter Bestand', () => {
    let { s } = paidAll(); // +48,00 bar
    expect(no(s, { type: 'cash.movement', movementId: 'm1', movementType: 'PAY_OUT', amountCents: 500, reason: null })).toMatchObject({ code: 'VALIDATION' });
    s = ok(s, { type: 'cash.movement', movementId: 'm1', movementType: 'PAY_OUT', amountCents: 500, reason: 'Brot Bäckerei' }).state;
    s = ok(s, { type: 'cash.movement', movementId: 'm2', movementType: 'PAY_IN', amountCents: 2_000, reason: 'Wechselgeld' }).state;
    expect(no(s, { type: 'cash.movement', movementId: 'm3', movementType: 'SAFE_DROP', amountCents: 1_000_000, reason: 'Tresor' }, { actor: MANAGER })).toMatchObject({ code: 'VALIDATION', details: { domainCode: 'CASH_INVALID' } });
    s = ok(s, { type: 'cash.movement', movementId: 'm3', movementType: 'SAFE_DROP', amountCents: 10_000, reason: 'Tresor' }, { actor: MANAGER }).state;
    expect(no(s, { type: 'cash.movement', movementId: 'm4', movementType: 'DRAWER_OPEN_NO_SALE', amountCents: 0, reason: 'Wechseln' })).toMatchObject({ code: 'FORBIDDEN' });
    const r = ok(s, { type: 'cash.movement', movementId: 'm4', movementType: 'DRAWER_OPEN_NO_SALE', amountCents: 0, reason: 'Wechseln' }, { actor: MANAGER });
    expect(r.events).toContainEqual({ type: 'drawer.kick', registerId: 'reg-1' });
    const changed = r.events.find((e) => e.type === 'cash.changed');
    // 100 + 48 − 5 + 20 − 100 = 63,00 €
    expect(changed).toMatchObject({ totals: { expectedCents: 6_300, drawerOpensWithoutSale: 1 } });
  });

  it('[CASH-007] Abschluss mit Zählung; Differenz nur mit Grund; danach keine Barzahlung ohne neue Sitzung', () => {
    const { s } = paidAll(); // erwartet 148,00 €
    const counts = { '10000': 1, '2000': 2, '500': 1, '100': 2, '50': 1 }; // 147,50 €
    expect(no(s, { type: 'cash.close', cashSessionId: 'cs-1', counts, reason: null }, { actor: MANAGER })).toMatchObject({ code: 'VALIDATION' });
    expect(no(s, { type: 'cash.close', cashSessionId: 'cs-1', counts, reason: 'x' })).toMatchObject({ code: 'FORBIDDEN' });
    const r = ok(s, { type: 'cash.close', cashSessionId: 'cs-1', counts, reason: 'Wechselgeld falsch' }, { actor: MANAGER });
    expect(r.state.register!.cashSessions['cs-1']).toMatchObject({ status: 'CLOSED', closing: { expectedCents: 14_800, countedCents: 14_750, differenceCents: -50 } });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'receipt.print', kind: 'CASH_CLOSING', cashSessionId: 'cs-1' }));
    expect(r.state.register!.openSessionByRegister).toEqual({});
    expect(no(r.state, { type: 'cash.movement', movementId: 'm9', movementType: 'PAY_IN', amountCents: 100, reason: 'x' })).toMatchObject({ code: 'CASH_SESSION_REQUIRED' });
  });
});

describe('[TST-056] [OFF-016] [OFF-019] Idempotenz und Determinismus', () => {
  it('Doppeltipp „Bezahlen“: gleiche Zahlungs-ID wird nicht zweimal gebucht (Szenario 2)', () => {
    let s = table();
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    const pay: Command = { type: 'payment.add', billId: 'b1', paymentId: 'pay-1', method: 'CASH', amountCents: 0, givenCents: 1_000, tipCents: 0, reference: null };
    s = ok(s, pay).state;
    expect(no(s, pay)).toMatchObject({ code: 'PAYMENT_EXISTS' });
    expect(no(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } })).toMatchObject({ code: 'BILL_EXISTS' });
  });

  it('Nachspielen derselben Befehle ergibt dieselben Belege und Prüfwerte', () => {
    const envs: CommandEnvelope[] = [];
    const ctx = { actor: MANAGER };
    const cmds: Command[] = [
      { type: 'cash.open', cashSessionId: 'cs-1', openingFloatCents: 5_000 },
      { type: 'order.open', orderId: 'o1', serviceType: 'TAKEAWAY', tableIds: [], guestCount: null, customerName: 'Demo', pickupAt: null },
      { type: 'order.addLine', orderId: 'o1', line: line('l1', { quantity: 3 }) },
      { type: 'order.addLine', orderId: 'o1', line: beer('l2') },
      { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ITEMS', lines: [{ lineId: 'l1', fraction: { num: 1, den: 3 } }] } },
      { type: 'payment.add', billId: 'b1', paymentId: 'p1', method: 'CASH', amountCents: 0, givenCents: 5_000, tipCents: 0, reference: null },
      { type: 'bill.issue', billId: 'b1', invoiceId: 'i1', customer: null },
      { type: 'bill.open', orderId: 'o1', billId: 'b2', split: { kind: 'ALL' } },
      { type: 'payment.add', billId: 'b2', paymentId: 'p2', method: 'CARD_MANUAL', amountCents: 4_150, givenCents: null, tipCents: 0, reference: 'T9' },
      { type: 'bill.issue', billId: 'b2', invoiceId: 'i2', customer: null },
      { type: 'order.close', orderId: 'o1' },
    ];
    let s = createLocationState('loc-1', []);
    const hashes: string[] = [];
    for (const c of cmds) {
      const e = env(c);
      envs.push(e);
      const r = applyCommand(s, e, ctx);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      hashes.push(...invoices(r.events).map((x) => x.hash));
      s = r.state;
    }
    let t = createLocationState('loc-1', []);
    const replayed: string[] = [];
    for (const e of structuredClone(envs)) {
      const r = applyCommand(t, e, ctx);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      replayed.push(...invoices(r.events).map((x) => x.hash));
      t = r.state;
    }
    expect(replayed).toEqual(hashes);
    expect(t).toEqual(s);
    expect(hashes).toHaveLength(2);
    expect(s.register!.sequences['seq-r']!.lastHash).toBe(hashes[1]);
  });

  it('Take-away mit anderer Verkaufsart auf dem Beleg', () => {
    let s = createLocationState('loc-1', []);
    s = ok(s, { type: 'cash.open', cashSessionId: 'cs-1', openingFloatCents: 0 }).state;
    s = ok(s, { type: 'order.open', orderId: 'o1', serviceType: 'TAKEAWAY', tableIds: [], guestCount: null, customerName: null, pickupAt: null }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    s = ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'p1', method: 'CASH', amountCents: 0, givenCents: 1_850, tipCents: 0, reference: null }).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'i1', customer: null }, undefined, { stamp: { rates: { 'tax-food': 800 } } });
    expect(invoices(r.events)[0]!.invoice).toMatchObject({ saleContext: 'TAKEAWAY', taxSummary: [{ rateBp: 800, grossCents: 1_850 }] });
    expect(no(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'i1', customer: null }, undefined, { stamp: { rates: {} } })).toMatchObject({ code: 'STAMP_MISSING' });
  });
});

// ------------------------------------------------------------------ Modul 3.5: integrierte Kartenzahlung
const CARD_STAMP = { card: { terminalId: 'term-1' } };
const status = (st: string, o: Partial<NonNullable<FinanceStamp['cardStatus']>> = {}) => ({
  stamp: { cardStatus: { status: st as 'SUCCEEDED', source: 'POLL' as const, providerPaymentId: 'sim_1', tipCents: null, reference: null, failureCode: null, ...o } },
});
const startCard = (s: LocationState, paymentId = 'card-1', amountCents = 4_600, tipCents = 0) =>
  ok(s, { type: 'payment.card.start', billId: 'b1', paymentId, amountCents, tipCents }, undefined, { stamp: CARD_STAMP });
const openAll = (s = table()) => ok(s, { type: 'bill.open', orderId: 'o1', billId: 'b1', split: { kind: 'ALL' } }).state;

describe('[TST-060] [PAY-002] [PAY-005] [PAY-007] [PAY-014] Kartenzahlung: Start und Status', () => {
  it('[PAY-005] Start legt die Zahlung „angelegt“ an; Beleg erst nach Erfolg; Terminal der Kasse', () => {
    const r = startCard(openAll());
    const p = r.state.register!.bills.b1!.payments[0]!;
    expect(p).toMatchObject({ method: 'CARD', status: 'CREATED', amountCents: 4_600, terminalId: 'term-1', providerPaymentId: null });
    expect(r.events).toContainEqual({ type: 'card.changed', kind: 'PAYMENT', paymentId: 'card-1', status: 'CREATED' });
    expect(no(r.state, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null })).toMatchObject({ code: 'BILL_NOT_COVERED', details: { inFlightCents: 4_600 } });
    let s = ok(r.state, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('PENDING')).state;
    const done = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED', { source: 'WEBHOOK', tipCents: 300, reference: 'TRM-0042' }));
    expect(done.state.register!.bills.b1!.payments[0]).toMatchObject({ status: 'SUCCEEDED', tipCents: 300, reference: 'TRM-0042', providerPaymentId: 'sim_1' });
    expect(done.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'payment.card.status', after: expect.objectContaining({ status: 'SUCCEEDED', source: 'WEBHOOK' }) }) }));
    s = ok(done.state, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null }).state;
    expect(s.register!.bills.b1!.status).toBe('ISSUED');
  });

  it('[PAY-014] [PAY-015] ohne Terminal oder im Schulungsmodus abgelehnt; Fakten der Bridge sind Pflicht', () => {
    const s = openAll();
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 100, tipCents: 0 })).toMatchObject({ code: 'CARD_TERMINAL_MISSING' });
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 100, tipCents: 0 }, undefined, { stamp: { ...CARD_STAMP, training: true } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 4_601, tipCents: 0 }, undefined, { stamp: CARD_STAMP })).toMatchObject({ code: 'VALIDATION' });
    expect(no(startCard(s).state, { type: 'payment.card.status', paymentId: 'card-1' })).toMatchObject({ code: 'STAMP_MISSING' });
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 100, tipCents: 0 }, { actor: KITCHEN }, { stamp: CARD_STAMP })).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('[PAY-007] Doppeltipp und zweiter Versuch: gleiche ID abgelehnt, neuer Versuch erst nach definitivem Ausgang (Szenario 2)', () => {
    let s = startCard(openAll(), 'card-1', 2_000).state;
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 2_000, tipCents: 0 }, undefined, { stamp: CARD_STAMP })).toMatchObject({ code: 'PAYMENT_EXISTS' });
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-2', amountCents: 2_000, tipCents: 0 }, undefined, { stamp: CARD_STAMP })).toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    // unklarer Ausgang: weiterhin kein neuer Versuch (Szenario 4)
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('UNKNOWN', { source: 'BRIDGE', providerPaymentId: null })).state;
    expect(no(s, { type: 'payment.card.start', billId: 'b1', paymentId: 'card-2', amountCents: 2_000, tipCents: 0 }, undefined, { stamp: CARD_STAMP })).toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    // Bargeld für den restlichen, nicht reservierten Betrag bleibt möglich
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CASH', amountCents: 0, givenCents: 5_000, tipCents: 0, reference: null }).state;
    expect(s.register!.bills.b1!.payments[1]).toMatchObject({ amountCents: 2_600, changeCents: 2_400 });
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('FAILED', { failureCode: 'DECLINED' })).state;
    s = startCard(s, 'card-2', 2_000).state;
    expect(s.register!.bills.b1!.payments.map((p) => p.status)).toEqual(['FAILED', 'SUCCEEDED', 'CREATED']);
  });

  it('[PAY-008] Status nur vorwärts: verspätetes „wartet“ nach Erfolg wird ignoriert, Widerspruch ist ein Fehler', () => {
    let s = startCard(openAll()).state;
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    expect(no(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('PENDING'))).toMatchObject({ code: 'PAYMENT_STATUS_STALE' });
    expect(no(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED'))).toMatchObject({ code: 'PAYMENT_STATUS_STALE' });
    expect(no(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('FAILED'))).toMatchObject({ code: 'VALIDATION', details: { domainCode: 'PAYMENT_TRANSITION_INVALID' } });
    expect(no(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('REFUNDED'))).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });

  it('[PAY-011] Kartenzahlung lässt sich nicht stornieren, nur per Gutschrift erstatten; Teilbeleg mit laufender Karte nicht abbrechbar', () => {
    let s = startCard(openAll()).state;
    expect(no(s, { type: 'bill.cancel', billId: 'b1', reason: 'Gast geht' }, { actor: MANAGER })).toMatchObject({ code: 'BILL_HAS_PAYMENTS' });
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    expect(no(s, { type: 'payment.void', paymentId: 'card-1', reason: 'Fehler' }, { actor: MANAGER })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED', details: { method: 'CARD' } });
  });

  it('[TBL-007] Tisch während Kartenzahlung verschieben: Zahlung bleibt an der Bestellung (Szenario 8, TST-024)', () => {
    let s = startCard(openAll(), 'card-1', 2_000).state;
    s = ok(s, { type: 'order.move', orderId: 'o1', toTableIds: ['t1'] }).state;
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CASH', amountCents: 0, givenCents: 2_600, tipCents: 0, reference: null }).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
    const [inv] = invoices(r.events);
    expect(inv!.invoice.order?.tableIds).toEqual(['t1']);
    expect(inv!.invoice.payments.map((p) => [p.method, p.amountCents])).toEqual([['CARD', 2_000], ['CASH', 2_600]]);
  });
});

describe('[TST-060] [PAY-005] [PAY-007] Kartenzahlung: Grenzfälle und Arbeitsliste der Bridge', () => {
  const code = (r: ReturnType<typeof no>) => (r as { details?: { domainCode?: string } }).details?.domainCode ?? (r as { code: string }).code;
  it('Start: ohne Terminal, im Schulungsmodus, doppelte ID, ohne Recht abgewiesen', () => {
    const s = openAll();
    const cmd: Command = { type: 'payment.card.start', billId: 'b1', paymentId: 'card-1', amountCents: 4_600, tipCents: 0 };
    expect(code(no(s, cmd))).toBe('CARD_TERMINAL_MISSING');
    expect(code(no(s, cmd, undefined, { stamp: { ...CARD_STAMP, training: true } }))).toBe('PAYMENT_NOT_ALLOWED');
    expect(no(s, cmd, { actor: KITCHEN }, { stamp: CARD_STAMP })).toMatchObject({ code: 'FORBIDDEN' });
    const a = startCard(s).state;
    expect(code(no(a, cmd, undefined, { stamp: CARD_STAMP }))).toBe('PAYMENT_EXISTS');
  });

  it('Status: ohne Fakten, Erstattungsstand direkt, unbekannte oder Bar-Zahlung abgewiesen; Trinkgeld und Referenz bei Erfolg', () => {
    const s = startCard(openAll(), 'card-1', 4_000).state;
    const cmd: Command = { type: 'payment.card.status', paymentId: 'card-1' };
    expect(code(no(s, cmd))).toBe('STAMP_MISSING');
    expect(code(no(s, cmd, undefined, status('REFUNDED')))).toBe('PAYMENT_NOT_ALLOWED');
    expect(code(no(s, { type: 'payment.card.status', paymentId: 'nope' }, undefined, status('SUCCEEDED')))).toBe('PAYMENT_NOT_FOUND');
    const cash = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CARD_MANUAL', amountCents: 600, givenCents: null, tipCents: 0, reference: null }).state;
    expect(code(no(cash, { type: 'payment.card.status', paymentId: 'cash-1' }, undefined, status('SUCCEEDED')))).toBe('PAYMENT_NOT_ALLOWED');
    const done = ok(s, cmd, undefined, status('SUCCEEDED', { tipCents: 300, reference: 'AUTH-9' })).state;
    expect(done.register!.bills.b1!.payments[0]).toMatchObject({ status: 'SUCCEEDED', tipCents: 300, reference: 'AUTH-9', providerPaymentId: 'sim_1' });
    expect(code(no(done, cmd, undefined, status('PENDING')))).toBe('PAYMENT_STATUS_STALE');
    const noTip = ok(s, cmd, undefined, status('SUCCEEDED', { tipCents: null, reference: null, providerPaymentId: null })).state;
    expect(noTip.register!.bills.b1!.payments[0]).toMatchObject({ tipCents: 0, reference: null });
  });

  it('Arbeitsliste: nur offene Kartenvorgänge; reservierter Erstattungsbetrag', () => {
    expect(cardWork(table())).toEqual([]);
    expect(cardWork({ ...table(), register: undefined } as unknown as LocationState)).toEqual([]);
    const s = startCard(openAll()).state;
    expect(cardWork(s)).toEqual([{ kind: 'PAYMENT', paymentId: 'card-1', status: 'CREATED' }]);
    const done = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    expect(cardWork(done)).toEqual([]);
    expect(pendingCardRefundCents(done.register!, 'card-1')).toBe(0);
  });
});

describe('[TST-060] [PAY-011] Erstattung auf Karte mit Gutschrift', () => {
  function cardPaid() {
    let s = startCard(openAll()).state;
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
    return { s: r.state, invoice: invoices(r.events)[0]!.invoice };
  }
  const credit = (s: LocationState, original: InvoiceSnapshot, previousCredits: InvoiceSnapshot[], invoiceId: string, refundId: string, selection: { kind: 'FULL' } | { kind: 'AMOUNT'; amountCents: number }, originalPaymentId = 'card-1') =>
    applyCommand(s, env({ type: 'invoice.credit', originalInvoiceId: 'inv-1', invoiceId, selection, reason: 'Reklamation', refund: { paymentId: refundId, method: 'CARD', originalPaymentId } }, { stamp: { original, previousCredits } }), { actor: MANAGER });

  it('[PAY-011] Teilerstattung, dann Rest; Betrag reserviert bis Ergebnis; Original wird teilweise/ganz erstattet', () => {
    const { s: s0, invoice } = cardPaid();
    const a = credit(s0, invoice, [], 'cn-1', 'ref-1', { kind: 'AMOUNT', amountCents: 1_000 });
    if (!a.ok) throw new Error(JSON.stringify(a.error));
    const cn1 = invoices(a.events)[0]!.invoice;
    expect(cn1.payments).toEqual([{ paymentId: 'ref-1', method: 'CARD', amountCents: -1_000, tipCents: 0, reference: null }]);
    expect(a.state.register!.cardRefunds!['ref-1']).toMatchObject({ originalPaymentId: 'card-1', amountCents: 1_000, status: 'CREATED', creditNoteId: 'cn-1' });
    expect(a.events).toContainEqual({ type: 'card.changed', kind: 'REFUND', paymentId: 'ref-1', status: 'CREATED' });
    let s = ok(a.state, { type: 'payment.card.status', paymentId: 'ref-1' }, undefined, status('SUCCEEDED', { providerPaymentId: 'sim_r1' })).state;
    expect(s.register!.bills.b1!.payments[0]).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundedCents: 1_000 });
    const b = credit(s, invoice, [cn1], 'cn-2', 'ref-2', { kind: 'FULL' });
    if (!b.ok) throw new Error(JSON.stringify(b.error));
    s = ok(b.state, { type: 'payment.card.status', paymentId: 'ref-2' }, undefined, status('SUCCEEDED')).state;
    expect(s.register!.bills.b1!.payments[0]).toMatchObject({ status: 'REFUNDED', refundedCents: 4_600 });
    expect(s.register!.cardRefunds!['ref-2']!.status).toBe('SUCCEEDED');
  });

  it('[PAY-011] laufende Erstattungen reservieren den Kartenbetrag (gemischte Zahlung Karte + bar)', () => {
    let s = startCard(openAll(), 'card-1', 2_000).state;
    s = ok(s, { type: 'payment.card.status', paymentId: 'card-1' }, undefined, status('SUCCEEDED')).state;
    s = ok(s, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CASH', amountCents: 0, givenCents: 2_600, tipCents: 0, reference: null }).state;
    const r = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-1', customer: null });
    const invoice = invoices(r.events)[0]!.invoice;
    const a = credit(r.state, invoice, [], 'cn-1', 'ref-1', { kind: 'AMOUNT', amountCents: 1_500 });
    if (!a.ok) throw new Error(JSON.stringify(a.error));
    const cn1 = invoices(a.events)[0]!.invoice;
    const b = credit(a.state, invoice, [cn1], 'cn-2', 'ref-2', { kind: 'AMOUNT', amountCents: 1_000 });
    expect(b.ok ? null : b.error).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED', details: { availableCents: 500 } });
  });

  it('[PAY-011] fehlgeschlagene Erstattung gibt den Betrag wieder frei; nur auf Kartenzahlungen des Belegs', () => {
    const { s: s0, invoice } = cardPaid();
    const wrong = credit(s0, invoice, [], 'cn-1', 'ref-1', { kind: 'FULL' }, 'pay-x');
    expect(wrong.ok ? null : wrong.error.code).toBe('PAYMENT_NOT_FOUND');
    const a = credit(s0, invoice, [], 'cn-1', 'ref-1', { kind: 'AMOUNT', amountCents: 4_600 });
    if (!a.ok) throw new Error(JSON.stringify(a.error));
    const s = ok(a.state, { type: 'payment.card.status', paymentId: 'ref-1' }, undefined, status('FAILED', { failureCode: 'PROVIDER_ERROR' })).state;
    expect(s.register!.bills.b1!.payments[0]).toMatchObject({ status: 'SUCCEEDED', refundedCents: 0 });
    expect(s.register!.cardRefunds!['ref-1']!.status).toBe('FAILED');
  });
});

describe('[TST-061] [VOU-005] [VOU-006] [VOU-017] Gutschein als Zahlungsart', () => {
  const CASHIER = auth({ 'order.create': {}, 'order.edit': {}, 'payment.create': {}, 'invoice.issue': {}, 'voucher.redeem': {} });
  const fact = (amountCents: number, o: Partial<NonNullable<FinanceStamp['voucher']>> = {}) => ({ stamp: { voucher: { voucherId: 'v-1', codeLast4: 'K7QZ', amountCents, balanceAfterCents: 1_000, ...o } } });
  const redeem = (s: LocationState, amountCents: number, paymentId = 'vp-1', ctx: ApplyContext = { actor: CASHIER }, o = fact(amountCents)) =>
    ok(s, { type: 'payment.voucher', billId: 'b1', paymentId, amountCents }, ctx, o);

  it('[VOU-005] Teileinlösung plus Barzahlung; Beleg führt die Gutscheinzahlung mit den letzten vier Zeichen', () => {
    const r = redeem(openAll(), 3_000);
    expect(r.state.register!.bills.b1!.payments[0]).toMatchObject({ method: 'VOUCHER', status: 'SUCCEEDED', amountCents: 3_000, tipCents: 0, reference: '…K7QZ', voucherId: 'v-1', voucherReversal: null });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'payment.voucher', after: expect.objectContaining({ codeLast4: 'K7QZ', amountCents: 3_000 }) }) }));
    const s = ok(r.state, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CASH', amountCents: 1_600, givenCents: 2_000, tipCents: 0, reference: null }).state;
    const issued = ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-v1', customer: null });
    expect(issued.state.register!.bills.b1!.status).toBe('ISSUED');
    const inv = invoices(issued.events)[0]!.invoice;
    expect(inv.payments).toEqual([
      expect.objectContaining({ method: 'VOUCHER', amountCents: 3_000, reference: '…K7QZ' }),
      expect.objectContaining({ method: 'CASH', amountCents: 1_600 }),
    ]);
  });

  it('[VOU-007] [VOU-018] Gutschein deckt höchstens den offenen Betrag; Recht, Fakt, Schulung und Doppel werden geprüft', () => {
    const s = openAll();
    expect(no(s, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 5_000 }, { actor: CASHIER }, fact(5_000))).toMatchObject({ code: 'VALIDATION' });
    expect(no(s, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 1_000 }, { actor: SERVICE }, fact(1_000))).toMatchObject({ code: 'FORBIDDEN' });
    expect(no(s, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 1_000 }, { actor: CASHIER })).toMatchObject({ code: 'STAMP_MISSING' });
    expect(no(s, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 1_000 }, { actor: CASHIER }, fact(999))).toMatchObject({ code: 'VALIDATION' });
    expect(no(s, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 1_000 }, { actor: CASHIER }, { stamp: { training: true, voucher: fact(1_000).stamp.voucher } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    const once = redeem(s, 1_000).state;
    expect(no(once, { type: 'payment.voucher', billId: 'b1', paymentId: 'vp-1', amountCents: 1_000 }, { actor: CASHIER }, fact(1_000))).toMatchObject({ code: 'PAYMENT_EXISTS' });
  });

  it('[VOU-017] Storno vor Ausstellung: Rückbuchung wird angestoßen und von der Bridge bestätigt', () => {
    const s0 = redeem(openAll(), 2_000).state;
    const v = ok(s0, { type: 'payment.void', paymentId: 'vp-1', reason: 'falscher Gutschein' }, { actor: MANAGER });
    expect(v.state.register!.bills.b1!.payments[0]).toMatchObject({ status: 'CANCELLED', voucherReversal: 'PENDING' });
    expect(v.events).toContainEqual({ type: 'voucher.reverse', paymentId: 'vp-1', voucherId: 'v-1' });
    expect(voucherWork(v.state)).toEqual([{ paymentId: 'vp-1', voucherId: 'v-1' }]);
    const done = ok(v.state, { type: 'payment.voucher.reversed', paymentId: 'vp-1' });
    expect(voucherWork(done.state)).toEqual([]);
    expect(no(done.state, { type: 'payment.voucher.reversed', paymentId: 'vp-1' })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    expect(no(done.state, { type: 'payment.voucher.reversed', paymentId: 'nope' })).toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
    expect(SYSTEM_COMMAND_TYPES.has('payment.voucher')).toBe(true);
    expect(SYSTEM_COMMAND_TYPES.has('payment.voucher.reversed')).toBe(true);
  });
});

describe('[TST-062] [DEP-005] Anzahlung als Zahlungsart', () => {
  const CASHIER = auth({ 'order.create': {}, 'order.edit': {}, 'payment.create': {}, 'invoice.issue': {} });
  const fact = (amountCents: number) => ({ stamp: { deposit: { depositId: 'd-1', reference: 'AZ-K7QZ-2B4D', amountCents, balanceAfterCents: 0 } } });
  const apply = (s: LocationState, amountCents: number, paymentId = 'dp-1') => ok(s, { type: 'payment.deposit', billId: 'b1', paymentId, amountCents }, { actor: CASHIER }, fact(amountCents));

  it('[DEP-005] Teilverrechnung plus Barzahlung; Beleg führt die Anzahlung mit Referenz', () => {
    const r = apply(openAll(), 2_500);
    expect(r.state.register!.bills.b1!.payments[0]).toMatchObject({ method: 'DEPOSIT', amountCents: 2_500, tipCents: 0, reference: 'AZ-K7QZ-2B4D', depositId: 'd-1', depositReversal: null });
    const s = ok(r.state, { type: 'payment.add', billId: 'b1', paymentId: 'cash-1', method: 'CASH', amountCents: 2_100, givenCents: 2_100, tipCents: 0, reference: null }).state;
    const inv = invoices(ok(s, { type: 'bill.issue', billId: 'b1', invoiceId: 'inv-d1', customer: null }).events)[0]!.invoice;
    expect(inv.payments).toEqual([expect.objectContaining({ method: 'DEPOSIT', amountCents: 2_500, reference: 'AZ-K7QZ-2B4D' }), expect.objectContaining({ method: 'CASH', amountCents: 2_100 })]);
  });

  it('[DEP-005] höchstens der offene Betrag; Fakt, Schulung, Doppel und manuelle Zahlungsart geprüft', () => {
    const s = openAll();
    expect(no(s, { type: 'payment.deposit', billId: 'b1', paymentId: 'dp-1', amountCents: 5_000 }, { actor: CASHIER }, fact(5_000))).toMatchObject({ code: 'VALIDATION' });
    expect(no(s, { type: 'payment.deposit', billId: 'b1', paymentId: 'dp-1', amountCents: 1_000 }, { actor: CASHIER })).toMatchObject({ code: 'STAMP_MISSING' });
    expect(no(s, { type: 'payment.deposit', billId: 'b1', paymentId: 'dp-1', amountCents: 1_000 }, { actor: CASHIER }, fact(999))).toMatchObject({ code: 'VALIDATION' });
    expect(no(s, { type: 'payment.deposit', billId: 'b1', paymentId: 'dp-1', amountCents: 1_000 }, { actor: CASHIER }, { stamp: { training: true, deposit: fact(1_000).stamp.deposit } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    expect(no(s, { type: 'payment.add', billId: 'b1', paymentId: 'x', method: 'DEPOSIT' as 'CASH', amountCents: 1_000, givenCents: null, tipCents: 0, reference: null }, { actor: CASHIER })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    const once = apply(s, 1_000).state;
    expect(no(once, { type: 'payment.deposit', billId: 'b1', paymentId: 'dp-1', amountCents: 1_000 }, { actor: CASHIER }, fact(1_000))).toMatchObject({ code: 'PAYMENT_EXISTS' });
    expect(SYSTEM_COMMAND_TYPES.has('payment.deposit')).toBe(true);
  });

  it('[DEP-008] Storno vor Ausstellung stößt die Rückbuchung an, die Bridge bestätigt', () => {
    const v = ok(apply(openAll(), 2_000).state, { type: 'payment.void', paymentId: 'dp-1', reason: 'falsche Anzahlung' }, { actor: MANAGER });
    expect(v.events).toContainEqual({ type: 'deposit.reverse', paymentId: 'dp-1', depositId: 'd-1' });
    expect(depositWork(v.state)).toEqual([{ paymentId: 'dp-1', depositId: 'd-1' }]);
    const done = ok(v.state, { type: 'payment.deposit.reversed', paymentId: 'dp-1' });
    expect(depositWork(done.state)).toEqual([]);
    expect(no(done.state, { type: 'payment.deposit.reversed', paymentId: 'dp-1' })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });
});

describe('[TST-061] [VOU-002] [VOU-003] [VOU-019] Gutscheinverkauf an der Kasse', () => {
  const RATES = { stamp: { rates: { 'tax-food': 300, 'tax-bev': 1700, 'tax-voucher': 0 } } };
  const gift = (lineId: string, o: Partial<NewLine> = {}, p: Partial<NewLine['product']> = {}) =>
    line(lineId, { product: product({ productId: 'p-gift', sku: 'GUTSCHEIN-50', name: 'Bon cadeau 50 €', kitchenName: 'BON', taxClassId: 'tax-voucher', stationId: null, unitPriceCents: 5_000, voucher: true, ...p }), ...o });
  function sale(lines: NewLine[], split: { kind: 'ALL' } | { kind: 'AMOUNT'; amountCents: number } = { kind: 'ALL' }, training = false) {
    let s = createLocationState('loc-1', ['t1']);
    s = ok(s, { type: 'cash.open', cashSessionId: 'cs-1', openingFloatCents: 10_000 }).state;
    s = ok(s, { type: 'order.open', orderId: 'o9', serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null }).state;
    for (const l of lines) s = ok(s, { type: 'order.addLine', orderId: 'o9', line: l }).state;
    s = ok(s, { type: 'bill.open', orderId: 'o9', billId: 'b9', split }).state;
    s = ok(s, { type: 'payment.add', billId: 'b9', paymentId: 'pay-9', method: 'CASH', amountCents: 0, givenCents: 20_000, tipCents: 0, reference: null }, undefined, { stamp: { ...RATES.stamp, training } }).state;
    return { s, issue: () => applyCommand(s, env({ type: 'bill.issue', billId: 'b9', invoiceId: 'inv-9', customer: null }, { stamp: { ...RATES.stamp, training } }), { actor: SERVICE }) };
  }

  it('[VOU-002] je Einheit ein Auftrag mit dem bezahlten Wert; Gutschein zu 0 % (Mehrzweck), Steuer erst bei Einlösung', () => {
    const r = sale([gift('g1', { quantity: 2 }), beer('l1')]).issue();
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    const inv = invoices(r.events)[0]!.invoice;
    expect(inv.taxSummary.find((t) => t.rateBp === 0)).toMatchObject({ grossCents: 10_000, taxCents: 0 });
    expect(r.events.filter((e) => e.type === 'voucher.sale')).toEqual([{ type: 'voucher.sale', saleKey: 'inv-9:g1:1' }, { type: 'voucher.sale', saleKey: 'inv-9:g1:2' }]);
    expect(voucherSaleWork(r.state)).toEqual([
      expect.objectContaining({ saleKey: 'inv-9:g1:1', amountCents: 5_000, kind: 'FIXED', status: 'PENDING' }),
      expect.objectContaining({ saleKey: 'inv-9:g1:2', amountCents: 5_000 }),
    ]);
    const done = ok(r.state, { type: 'voucher.issued', saleKey: 'inv-9:g1:1' }, undefined, { stamp: { voucherIssue: { voucherId: 'v-9', codeLast4: 'AB12', validUntil: '2029-12-21' } } });
    expect(done.state.register!.voucherSales!['inv-9:g1:1']).toMatchObject({ status: 'ISSUED', voucherId: 'v-9', codeLast4: 'AB12' });
    expect(done.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'voucher.sold', resourceType: 'voucher' }) }));
    expect(voucherSaleWork(done.state)).toHaveLength(1);
    expect(no(done.state, { type: 'voucher.issued', saleKey: 'inv-9:g1:1' }, undefined, { stamp: { voucherIssue: { voucherId: 'v-9', codeLast4: 'AB12', validUntil: '2029-12-21' } } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
    expect(no(done.state, { type: 'voucher.issued', saleKey: 'inv-9:g1:2' })).toMatchObject({ code: 'STAMP_MISSING' });
    expect(SYSTEM_COMMAND_TYPES.has('voucher.issued')).toBe(true);
  });

  it('[VOU-003] frei wählbarer Wert über offenen Artikel ohne Preisrecht; Verkauf nur mit voucher.sell', () => {
    const r = sale([gift('g1', {}, { openItem: true, unitPriceCents: 3_333 })]).issue();
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    expect(voucherSaleWork(r.state)).toEqual([expect.objectContaining({ kind: 'OPEN', amountCents: 3_333 })]);
    expect(r.events.some((e) => e.type === 'audit' && e.audit.action === 'order.price.override')).toBe(false);
    let s = createLocationState('loc-1', ['t1']);
    s = ok(s, { type: 'order.open', orderId: 'o9', serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null }).state;
    expect(no(s, { type: 'order.addLine', orderId: 'o9', line: gift('g1') }, { actor: KITCHEN })).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('[INV-017] Schulungsmodus: kein Gutschein; Teilung nach Betrag mit Gutschein abgelehnt; kein Gutschein mit Gutschein', () => {
    const t = sale([gift('g1')], { kind: 'ALL' }, true).issue();
    expect(t.ok && voucherSaleWork(t.state)).toEqual([]);
    let s = createLocationState('loc-1', ['t1']);
    s = ok(s, { type: 'order.open', orderId: 'o9', serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o9', line: gift('g1') }).state;
    const part = ok(s, { type: 'bill.open', orderId: 'o9', billId: 'b9', split: { kind: 'AMOUNT', amountCents: 2_000 } }).state;
    const paid = ok(part, { type: 'payment.add', billId: 'b9', paymentId: 'p', method: 'EXTERNAL', amountCents: 2_000, givenCents: null, tipCents: 0, reference: null }).state;
    expect(no(paid, { type: 'bill.issue', billId: 'b9', invoiceId: 'inv-9', customer: null }, undefined, RATES)).toMatchObject({ code: 'VALIDATION', details: { reason: 'voucher_sale' } });
    const all = ok(s, { type: 'bill.open', orderId: 'o9', billId: 'b8', split: { kind: 'ALL' } }).state;
    const CASHIER = auth({ 'payment.create': {}, 'voucher.redeem': {} });
    expect(no(all, { type: 'payment.voucher', billId: 'b8', paymentId: 'vp', amountCents: 1_000 }, { actor: CASHIER }, { stamp: { voucher: { voucherId: 'v', codeLast4: 'AAAA', amountCents: 1_000, balanceAfterCents: 0 } } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });

  it('[VOU-007] Gutschrift auf einen Gutscheinverkauf wird abgewiesen (erst Gutschein stornieren)', () => {
    const r = sale([gift('g1')]).issue();
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    const inv = invoices(r.events)[0]!.invoice;
    expect(no(r.state, { type: 'invoice.credit', originalInvoiceId: 'inv-9', invoiceId: 'cn-9', selection: { kind: 'FULL' }, reason: 'Kunde will nicht', refund: null }, { actor: MANAGER }, { stamp: { original: inv, previousCredits: [] } })).toMatchObject({ code: 'PAYMENT_NOT_ALLOWED' });
  });
});
