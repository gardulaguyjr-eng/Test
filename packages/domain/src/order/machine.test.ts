import { describe, expect, it } from 'vitest';
import { applyCommand, createLocationState, orderTotals, syncTables, type ApplyContext, type Authorizer } from './machine.js';
import type { Command, CommandEnvelope, NewLine } from './commands.js';
import type { DomainEvent, KitchenTicketDraft, LocationState } from './types.js';

// ------------------------------------------------------------------ Hilfen (fiktive Daten)
type Grants = Record<string, { maxDiscountBp?: number; ownOnly?: boolean; withinMinutes?: number }>;
const auth = (g: Grants): Authorizer => ({ has: (k) => k in g, constraintsFor: (k) => (k in g ? g[k]! : null) });
const SERVICE = auth({ 'order.create': {}, 'order.edit': {}, 'order.cancel': { ownOnly: true, withinMinutes: 5 }, 'order.discount': { maxDiscountBp: 1000 }, 'order.transfer': { ownOnly: true } });
const TEMP = auth({ 'order.create': {}, 'order.edit': {} });
const MANAGER = auth({ 'order.create': {}, 'order.edit': {}, 'order.cancel': {}, 'order.discount': {}, 'order.price.override': {}, 'order.transfer': {} });
const KITCHEN = auth({});

let seq = 0;
const T0 = Date.parse('2026-12-20T18:00:00Z');
function env(command: Command, o: { actorId?: string; approvedBy?: string | null; minutes?: number } = {}): CommandEnvelope {
  seq++;
  return { eventId: `ev-${seq}`, schemaVersion: 1, issuedAt: new Date(T0 + (o.minutes ?? seq / 100) * 60_000).toISOString(), deviceId: 'tab-1', actorId: o.actorId ?? 'emp-anna', approvedBy: o.approvedBy ?? null, command };
}
function run(state: LocationState, command: Command, ctx: ApplyContext = { actor: SERVICE }, o: Parameters<typeof env>[1] = {}) {
  return applyCommand(state, env(command, o), ctx);
}
function ok(state: LocationState, command: Command, ctx?: ApplyContext, o?: Parameters<typeof env>[1]): { state: LocationState; events: DomainEvent[] } {
  const r = run(state, command, ctx, o);
  if (!r.ok) throw new Error(`abgelehnt: ${JSON.stringify(r.error)}`);
  return r;
}
const tickets = (events: DomainEvent[]): KitchenTicketDraft[] => events.flatMap((e) => (e.type === 'kitchen.ticket' ? [e.ticket] : []));
const product = (o: Partial<NewLine['product']> = {}): NewLine['product'] => ({
  productId: 'p-burger', variantId: null, sku: 'DEMO-BURGER', name: 'Burger Démo', kitchenName: 'BURGER', taxClassId: 'tax-food', stationId: 'st-kitchen',
  allergenKeys: ['gluten', 'milk'], unitPriceCents: 1850, priceListId: 'pl-std', openItem: false, manualPrice: false, ...o,
});
const line = (lineId: string, o: Partial<NewLine> = {}): NewLine => ({ lineId, product: product(), quantity: 1, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: 'MAIN', hold: false, components: null, ...o });
const beer = (lineId: string) => line(lineId, { product: product({ productId: 'p-beer', sku: 'DEMO-BEER', name: 'Bière', kitchenName: 'BIÈRE', stationId: 'st-bar', allergenKeys: ['gluten'], unitPriceCents: 450 }), courseId: null });

function opened(tableIds = ['t4']): LocationState {
  return ok(createLocationState('loc-1', ['t1', 't4', 't5', 't6']), { type: 'order.open', orderId: 'o1', serviceType: 'TABLE', tableIds, guestCount: 4, customerName: null, pickupAt: null }).state;
}
function sentBurger(): LocationState {
  let s = opened();
  s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1', { quantity: 2 }) }).state;
  return ok(s, { type: 'order.send', orderId: 'o1', sendId: 'send-1', lineIds: null }).state;
}

// ------------------------------------------------------------------ Tests
describe('[TST-047] [POS-001] [POS-003] [TBL-005] Bestellung öffnen und Tischstatus', () => {
  it('[POS-003] [TBL-005] Tisch öffnen mit Gästezahl: Tisch belegt, Nummer vergeben, Ereignisse', () => {
    const r = ok(createLocationState('loc-1', ['t4']), { type: 'order.open', orderId: 'o1', serviceType: 'TABLE', tableIds: ['t4'], guestCount: 4, customerName: null, pickupAt: null });
    expect(r.state.orders.o1).toMatchObject({ number: 1, status: 'OPEN', guestCount: 4, ownerId: 'emp-anna', tableIds: ['t4'], version: 1 });
    expect(r.state.tables.t4).toMatchObject({ status: 'OCCUPIED', orderIds: ['o1'] });
    expect(r.events).toEqual([{ type: 'table.changed', tableId: 't4', status: 'OCCUPIED' }, { type: 'order.changed', orderId: 'o1', version: 1 }]);
    const g = ok(r.state, { type: 'order.setGuests', orderId: 'o1', guestCount: 6 });
    expect(g.state.orders.o1!.guestCount).toBe(6);
  });

  it('[POS-001] [POS-022] Theke und Take-away ohne Tisch, mit Name und Abholzeit', () => {
    const s = createLocationState('loc-1', ['t4']);
    const r = ok(s, { type: 'order.open', orderId: 'o2', serviceType: 'TAKEAWAY', tableIds: [], guestCount: null, customerName: 'Martin', pickupAt: '2026-12-20T19:30:00Z' });
    expect(r.state.orders.o2).toMatchObject({ serviceType: 'TAKEAWAY', customerName: 'Martin', pickupAt: '2026-12-20T19:30:00Z' });
    expect(run(s, { type: 'order.open', orderId: 'o3', serviceType: 'COUNTER', tableIds: ['t4'], guestCount: null, customerName: null, pickupAt: null })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(run(s, { type: 'order.open', orderId: 'o3', serviceType: 'TABLE', tableIds: [], guestCount: 2, customerName: null, pickupAt: null })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('[OFF-008] belegter oder unbekannter Tisch wird abgelehnt; gleiche Bestell-ID nicht zweimal', () => {
    const s = opened();
    expect(run(s, { type: 'order.open', orderId: 'o2', serviceType: 'TABLE', tableIds: ['t4'], guestCount: 2, customerName: null, pickupAt: null })).toMatchObject({ ok: false, error: { code: 'TABLE_OCCUPIED' } });
    expect(run(s, { type: 'order.open', orderId: 'o2', serviceType: 'TABLE', tableIds: ['t99'], guestCount: 2, customerName: null, pickupAt: null })).toMatchObject({ ok: false, error: { code: 'TABLE_NOT_FOUND' } });
    expect(run(s, { type: 'order.open', orderId: 'o1', serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null })).toMatchObject({ ok: false, error: { code: 'ORDER_EXISTS' } });
  });

  it('[PERM-001] Küche darf keine Bestellung öffnen', () => {
    expect(run(createLocationState('l', ['t1']), { type: 'order.open', orderId: 'o', serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null }, { actor: KITCHEN })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('[OFF-020] neue Tische aus den Stammdaten übernehmen, ohne Belegung anzutasten', () => {
    const s = syncTables(opened(), ['t4', 't7']);
    expect(s.tables.t4!.status).toBe('OCCUPIED');
    expect(s.tables.t7!.status).toBe('FREE');
  });

  it('[POS-018] ursprünglicher Zustand bleibt unverändert (rein funktional)', () => {
    const s = opened();
    const copy = structuredClone(s);
    ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') });
    expect(s).toEqual(copy);
  });
});

describe('[TST-047] [POS-004] [POS-006] [POS-008] [POS-012] Positionen', () => {
  it('[POS-004] [POS-006] [POS-008] hinzufügen mit Hinweis und Sitzplatz, ändern und entfernen solange nicht gesendet', () => {
    let s = opened();
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1', { note: 'pour la table', kitchenNote: 'sans oignons', seat: 2 }) }).state;
    s = ok(s, { type: 'order.updateLine', orderId: 'o1', lineId: 'l1', changes: { quantity: 3, seat: 1, kitchenNote: 'bien cuit' } }).state;
    expect(s.orders.o1!.lines[0]).toMatchObject({ quantity: 3, seat: 1, kitchenNote: 'bien cuit', note: 'pour la table', addedBy: 'emp-anna', kitchen: 'PENDING' });
    s = ok(s, { type: 'order.removeLine', orderId: 'o1', lineId: 'l1' }).state;
    expect(s.orders.o1!.lines).toEqual([]);
  });

  it('[POS-012] Modifier-Snapshot mit Aufpreis und Allergenen; Betrag inkl. Modifier', () => {
    const mods = [{ optionId: 'm-cheese', groupId: 'g-extra', name: 'Fromage', kitchenName: '+FROMAGE', priceDeltaCents: 150, quantity: 2, allergenKeys: ['milk'] }];
    const s = ok(opened(), { type: 'order.addLine', orderId: 'o1', line: line('l1', { quantity: 2, modifiers: mods }) }).state;
    expect(orderTotals(s.orders.o1!)).toMatchObject({ totalCents: (1850 + 300) * 2 });
  });

  it('[POS-004] ungültige Eingaben werden abgelehnt', () => {
    const s = opened();
    for (const bad of [line('x', { quantity: 0 }), line('x', { quantity: 1000 }), line('x', { seat: 0 }), line('x', { kitchenNote: 'x'.repeat(201) }), line('x', { product: product({ unitPriceCents: -1 }) })]) {
      expect(run(s, { type: 'order.addLine', orderId: 'o1', line: bad })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    const s2 = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    expect(run(s2, { type: 'order.addLine', orderId: 'o1', line: line('l1') })).toMatchObject({ ok: false, error: { code: 'LINE_EXISTS' } });
    expect(run(s2, { type: 'order.updateLine', orderId: 'o1', lineId: 'nope', changes: {} })).toMatchObject({ ok: false, error: { code: 'LINE_NOT_FOUND' } });
    expect(run(s2, { type: 'order.addLine', orderId: 'nope', line: line('l2') })).toMatchObject({ ok: false, error: { code: 'ORDER_NOT_FOUND' } });
  });

  it('[POS-007] [CAT-014] offene Artikel und manuelle Preise nur mit order.price.override; sonst Manager-Freigabe', () => {
    const s = opened();
    const open = line('l9', { product: product({ productId: null, sku: null, name: 'Vin du moment', kitchenName: 'VIN', openItem: true, unitPriceCents: 790, priceListId: null }) });
    expect(run(s, { type: 'order.addLine', orderId: 'o1', line: open })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN', details: { permission: 'order.price.override' } } });
    const r = ok(s, { type: 'order.addLine', orderId: 'o1', line: open }, { actor: SERVICE, approver: MANAGER }, { approvedBy: 'emp-chef' });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'audit', audit: expect.objectContaining({ action: 'order.price.override', approvedBy: 'emp-chef' }) }));
    expect(run(s, { type: 'order.addLine', orderId: 'o1', line: line('l8', { product: product({ productId: null }) }) }, { actor: MANAGER })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

describe('[TST-047] [POS-009] [POS-010] [POS-013] [PRT-007] Senden, Gänge, Nachdruck', () => {
  it('[POS-009] Senden erzeugt einen Bon je Station; gehaltene Positionen bleiben zurück', () => {
    let s = opened();
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1', { kitchenNote: 'saignant', seat: 2 }) }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: beer('l2') }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l3', { hold: true, courseId: 'DESSERT', product: product({ productId: 'p-mousse', kitchenName: 'MOUSSE', stationId: 'st-dessert', allergenKeys: ['eggs'] }) }) }).state;
    const r = ok(s, { type: 'order.send', orderId: 'o1', sendId: 'send-1', lineIds: null });
    const t = tickets(r.events);
    expect(t.map((x) => [x.stationId, x.items.map((i) => i.name), x.flags])).toEqual([['st-bar', ['BIÈRE'], []], ['st-kitchen', ['BURGER'], []]]);
    expect(t[1]).toMatchObject({ orderNumber: 1, tableIds: ['t4'], guestCount: 4, staffId: 'emp-anna', ticketId: 'send-1:st-kitchen' });
    expect(t[1]!.items[0]).toMatchObject({ quantity: 1, note: 'saignant', seat: 2, allergenKeys: ['gluten', 'milk'], courseId: 'MAIN' });
    expect(t.map((x) => x.ticketNumber)).toEqual([1, 2]);
    expect(r.state.orders.o1!.lines.map((l) => l.kitchen)).toEqual(['SENT', 'SENT', 'HELD']);
    expect(r.state.tables.t4!.lastActivityAt).not.toBeNull();
  });

  it('[POS-009] Gang abrufen sendet die gehaltenen Positionen des Gangs als Nachsendung', () => {
    let s = opened();
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l2', { hold: true, courseId: 'DESSERT' }) }).state;
    s = ok(s, { type: 'order.send', orderId: 'o1', sendId: 's1', lineIds: null }).state;
    const r = ok(s, { type: 'order.fireCourse', orderId: 'o1', sendId: 's2', courseId: 'DESSERT' });
    expect(tickets(r.events)).toEqual([expect.objectContaining({ flags: ['RESEND'], items: [expect.objectContaining({ lineId: 'l2' })] })]);
    expect(run(r.state, { type: 'order.fireCourse', orderId: 'o1', sendId: 's3', courseId: 'DESSERT' })).toMatchObject({ ok: false, error: { code: 'NOTHING_TO_SEND' } });
  });

  it('[POS-018] zweites Senden ohne neue Positionen und gleiche Sende-ID werden abgelehnt', () => {
    const s = sentBurger();
    expect(run(s, { type: 'order.send', orderId: 'o1', sendId: 'send-2', lineIds: null })).toMatchObject({ ok: false, error: { code: 'NOTHING_TO_SEND' } });
    const s2 = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l2') }).state;
    expect(run(s2, { type: 'order.send', orderId: 'o1', sendId: 'send-1', lineIds: null })).toMatchObject({ ok: false, error: { code: 'SEND_EXISTS' } });
  });

  it('[POS-009] gezieltes Senden einzelner (auch gehaltener) Positionen', () => {
    let s = opened();
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1', { hold: true }) }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l2') }).state;
    const r = ok(s, { type: 'order.send', orderId: 'o1', sendId: 's1', lineIds: ['l1'] });
    expect(r.state.orders.o1!.lines.map((l) => l.kitchen)).toEqual(['SENT', 'PENDING']);
    const h = ok(r.state, { type: 'order.holdLines', orderId: 'o1', lineIds: ['l2'], held: true }).state;
    expect(run(h, { type: 'order.holdLines', orderId: 'o1', lineIds: ['l1'], held: true })).toMatchObject({ ok: false, error: { code: 'LINE_ALREADY_SENT' } });
  });

  it('[POS-010] Nachdruck eines Sendevorgangs mit Kennzeichnung NACHDRUCK und aktuellem Stand', () => {
    let s = sentBurger();
    s = ok(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'Erreur de saisie' }).state;
    const r = ok(s, { type: 'order.resend', orderId: 'o1', sendId: 'send-r', ofSendId: 'send-1' });
    expect(tickets(r.events)).toEqual([expect.objectContaining({ flags: ['REPRINT'], items: [expect.objectContaining({ lineId: 'l1', quantity: 1 })] })]);
    expect(run(r.state, { type: 'order.resend', orderId: 'o1', sendId: 'x', ofSendId: 'nope' })).toMatchObject({ ok: false, error: { code: 'SEND_NOT_FOUND' } });
  });

  it('[POS-013] Menü: Bestandteile mit eigenem Gang und eigener Station, gangweise gesendet', () => {
    const comp = (componentId: string, kitchenName: string, courseId: string, stationId: string) => ({
      componentId, slotId: `slot-${courseId}`, product: { productId: `p-${componentId}`, variantId: null, name: kitchenName, kitchenName, taxClassId: 'tax-food', stationId, allergenKeys: courseId === 'DESSERT' ? ['eggs'] : [] }, surchargeCents: courseId === 'MAIN' ? 300 : 0, modifiers: [], courseId,
    });
    let s = opened();
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('m1', { product: product({ productId: 'p-menu', name: 'Menu du jour', kitchenName: 'MENU', unitPriceCents: 3200, stationId: null, allergenKeys: [] }), courseId: null, components: [comp('c1', 'VELOUTÉ', 'STARTER', 'st-kitchen'), comp('c2', 'FILET', 'MAIN', 'st-kitchen'), comp('c3', 'MOUSSE', 'DESSERT', 'st-dessert')] }) }).state;
    s = ok(s, { type: 'order.holdLines', orderId: 'o1', lineIds: ['m1'], held: true }).state;
    let r = ok(s, { type: 'order.fireCourse', orderId: 'o1', sendId: 's1', courseId: 'STARTER' });
    expect(tickets(r.events)).toEqual([expect.objectContaining({ stationId: 'st-kitchen', items: [expect.objectContaining({ componentId: 'c1', name: 'VELOUTÉ' })] })]);
    // Menü ist teilweise gesendet: nicht mehr änderbar
    expect(run(r.state, { type: 'order.updateLine', orderId: 'o1', lineId: 'm1', changes: { quantity: 2 } })).toMatchObject({ ok: false, error: { code: 'LINE_ALREADY_SENT' } });
    r = ok(r.state, { type: 'order.fireCourse', orderId: 'o1', sendId: 's2', courseId: 'DESSERT' });
    expect(tickets(r.events)).toEqual([expect.objectContaining({ stationId: 'st-dessert', flags: ['RESEND'], items: [expect.objectContaining({ componentId: 'c3', allergenKeys: ['eggs'] })] })]);
    expect(orderTotals(r.state.orders.o1!).totalCents).toBe(3500);
    // Storno des Menüs: Storno-Bon für die gesendeten Bestandteile
    const v = ok(r.state, { type: 'order.voidLine', orderId: 'o1', lineId: 'm1', quantity: 1, reason: 'Client parti' }, { actor: MANAGER });
    expect(tickets(v.events).flatMap((t) => t.items.map((i) => i.componentId))).toEqual(['c3', 'c1']);
    expect(orderTotals(v.state.orders.o1!).totalCents).toBe(0);
  });
});

describe('[TST-047] [POS-005] [POS-011] [POS-016] Storno, Retoure, Manager-Freigabe', () => {
  it('[POS-005] gesendete Position nicht ändern, sondern stornieren: Grund Pflicht, Storno-Bon, Audit', () => {
    const s = sentBurger();
    expect(run(s, { type: 'order.removeLine', orderId: 'o1', lineId: 'l1' })).toMatchObject({ ok: false, error: { code: 'LINE_ALREADY_SENT' } });
    expect(run(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: '  ' })).toMatchObject({ ok: false, error: { code: 'VALIDATION', details: { field: 'reason' } } });
    const r = ok(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'Erreur de saisie' }, undefined, { minutes: 3 });
    expect(r.state.orders.o1!.lines[0]).toMatchObject({ quantity: 2, voidedQuantity: 1 });
    expect(tickets(r.events)).toEqual([expect.objectContaining({ flags: ['VOID'], items: [expect.objectContaining({ quantity: 1, name: 'BURGER' })] })]);
    expect(r.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.line.voided', reason: 'Erreur de saisie', approvedBy: null, before: expect.objectContaining({ voidedQuantity: 0 }) }) });
    expect(orderTotals(r.state.orders.o1!).totalCents).toBe(1850);
    expect(run(r.state, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 2, reason: 'x' })).toMatchObject({ ok: false, error: { code: 'QUANTITY_EXCEEDED', details: { available: 1 } } });
  });

  it('[POS-005] ungesendete Position wird entfernt, nicht storniert', () => {
    const s = ok(opened(), { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    expect(run(s, { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'x' })).toMatchObject({ ok: false, error: { code: 'LINE_NOT_SENT' } });
  });

  it('[POS-016] [PERM-004] nach Ablauf der Frist bzw. fremde Position: Freigabe nötig; Freigabe durch Manager wirkt und wird protokolliert', () => {
    const s = sentBurger();
    const late = { type: 'order.voidLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'Plat renvoyé' } as const;
    expect(run(s, late, undefined, { minutes: 10 })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED', details: { permission: 'order.cancel' } } });
    expect(run(s, late, undefined, { actorId: 'emp-ben', minutes: 2 })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED' } });
    expect(run(s, late, { actor: SERVICE, approver: SERVICE }, { minutes: 10, approvedBy: 'emp-ben' })).toMatchObject({ ok: false, error: { code: 'APPROVAL_INSUFFICIENT' } });
    const r = ok(s, late, { actor: SERVICE, approver: MANAGER }, { minutes: 10, approvedBy: 'emp-chef' });
    expect(r.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.line.voided', approvedBy: 'emp-chef' }) });
    // ohne Grundrecht und ohne Freigabe: verboten
    expect(run(s, late, { actor: TEMP })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('[POS-011] Retoure ohne Küchenbon, getrennt vom Storno gezählt', () => {
    const r = ok(sentBurger(), { type: 'order.returnLine', orderId: 'o1', lineId: 'l1', quantity: 1, reason: 'Réclamation : trop cuit' }, { actor: MANAGER });
    expect(r.state.orders.o1!.lines[0]).toMatchObject({ voidedQuantity: 0, returnedQuantity: 1 });
    expect(tickets(r.events)).toEqual([]);
    expect(r.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.line.returned' }) });
  });
});

describe('[TST-047] [POS-015] Rabatte', () => {
  it('[POS-015] Rabatt innerhalb der Rollengrenze direkt, darüber nur mit Freigabe; immer mit Grund und Audit', () => {
    const s = sentBurger(); // 2 × 18,50 = 37,00
    const ten = ok(s, { type: 'order.setLineDiscount', orderId: 'o1', lineId: 'l1', discount: { kind: 'PERCENT', bp: 1000 }, reason: 'Fidélité' });
    expect(orderTotals(ten.state.orders.o1!).totalCents).toBe(3330);
    expect(run(s, { type: 'order.setLineDiscount', orderId: 'o1', lineId: 'l1', discount: { kind: 'PERCENT', bp: 10_000 }, reason: 'Offert' })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED', details: { permission: 'order.discount' } } });
    // Betrag 5 € auf 37 € ≈ 13,5 % > 10 %
    expect(run(s, { type: 'order.setDiscount', orderId: 'o1', discount: { kind: 'AMOUNT', cents: 500 }, reason: 'Geste' })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED' } });
    const offert = ok(s, { type: 'order.setDiscount', orderId: 'o1', discount: { kind: 'PERCENT', bp: 10_000 }, reason: 'Offert par la maison' }, { actor: SERVICE, approver: MANAGER }, { approvedBy: 'emp-chef' });
    expect(orderTotals(offert.state.orders.o1!)).toMatchObject({ orderDiscountCents: 3700, totalCents: 0 });
    expect(offert.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.discount.set', resourceType: 'order', approvedBy: 'emp-chef', reason: 'Offert par la maison' }) });
    expect(run(s, { type: 'order.setDiscount', orderId: 'o1', discount: { kind: 'AMOUNT', cents: 5000 }, reason: 'x' }, { actor: MANAGER })).toMatchObject({ ok: false, error: { code: 'VALIDATION', details: { field: 'discount' } } });
    expect(run(s, { type: 'order.setDiscount', orderId: 'o1', discount: { kind: 'PERCENT', bp: 500 }, reason: '' }, { actor: MANAGER })).toMatchObject({ ok: false, error: { code: 'VALIDATION', details: { field: 'reason' } } });
    const removed = ok(ten.state, { type: 'order.setLineDiscount', orderId: 'o1', lineId: 'l1', discount: null, reason: 'Erreur' });
    expect(orderTotals(removed.state.orders.o1!).totalCents).toBe(3700);
  });
});

describe('[TST-047] [TBL-006] [TBL-007] [POS-020] Tische verschieben, zusammenlegen, übergeben', () => {
  it('[TBL-007] ganze Bestellung umsetzen: alter Tisch zu reinigen, neuer belegt; belegter Zieltisch abgelehnt', () => {
    let s = opened(['t4']);
    s = ok(s, { type: 'order.open', orderId: 'o2', serviceType: 'TABLE', tableIds: ['t6'], guestCount: 2, customerName: null, pickupAt: null }).state;
    expect(run(s, { type: 'order.move', orderId: 'o1', toTableIds: ['t6'] })).toMatchObject({ ok: false, error: { code: 'TABLE_OCCUPIED', details: { tableId: 't6' } } });
    const r = ok(s, { type: 'order.move', orderId: 'o1', toTableIds: ['t5'] });
    expect(r.state.tables.t4).toMatchObject({ status: 'CLEANING', orderIds: [] });
    expect(r.state.tables.t5).toMatchObject({ status: 'OCCUPIED', orderIds: ['o1'] });
    expect(r.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.moved', before: { tableIds: ['t4'] }, after: { tableIds: ['t5'] } }) });
    const free = ok(r.state, { type: 'table.setStatus', tableId: 't4', status: 'FREE' });
    expect(free.state.tables.t4!.status).toBe('FREE');
    expect(run(r.state, { type: 'table.setStatus', tableId: 't5', status: 'FREE' })).toMatchObject({ ok: false, error: { code: 'TABLE_HAS_ORDERS' } });
  });

  it('[TBL-006] spontan zusammenlegen und wieder trennen', () => {
    let s = opened(['t4']);
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    s = ok(s, { type: 'order.open', orderId: 'o2', serviceType: 'TABLE', tableIds: ['t5'], guestCount: 2, customerName: null, pickupAt: null }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o2', line: beer('l2') }).state;
    s = ok(s, { type: 'order.setAllergyNote', orderId: 'o2', seat: null, note: 'Arachides' }).state;
    const m = ok(s, { type: 'order.merge', orderId: 'o2', intoOrderId: 'o1' });
    expect(m.state.orders.o1).toMatchObject({ tableIds: ['t4', 't5'], guestCount: 6, allergyNotes: [{ seat: null, note: 'Arachides' }] });
    expect(m.state.orders.o1!.lines.map((l) => l.lineId)).toEqual(['l1', 'l2']);
    expect(m.state.orders.o2).toMatchObject({ status: 'MERGED', lines: [], tableIds: [] });
    expect(m.state.tables.t5!.orderIds).toEqual(['o1']);
    // trennen: Tisch 5 freigeben
    const split = ok(m.state, { type: 'order.move', orderId: 'o1', toTableIds: ['t4'] });
    expect(split.state.tables.t5).toMatchObject({ status: 'CLEANING', orderIds: [] });
    expect(run(m.state, { type: 'order.addLine', orderId: 'o2', line: line('l3') })).toMatchObject({ ok: false, error: { code: 'ORDER_NOT_OPEN' } });
  });

  it('[TBL-007] einzelne Positionen auf eine andere Bestellung verschieben (auch gesendete)', () => {
    let s = sentBurger();
    s = ok(s, { type: 'order.open', orderId: 'o2', serviceType: 'TABLE', tableIds: ['t6'], guestCount: 1, customerName: null, pickupAt: null }).state;
    const r = ok(s, { type: 'order.moveLines', orderId: 'o1', lineIds: ['l1'], toOrderId: 'o2' });
    expect(r.state.orders.o1!.lines).toEqual([]);
    expect(r.state.orders.o2!.lines[0]).toMatchObject({ lineId: 'l1', kitchen: 'SENT' });
    expect(run(r.state, { type: 'order.moveLines', orderId: 'o2', lineIds: ['l1', 'l1'], toOrderId: 'o1' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('[POS-020] übergeben: eigene Bestellung direkt, fremde nur mit Freigabe; Audit', () => {
    const s = opened();
    const r = ok(s, { type: 'order.transfer', orderId: 'o1', toEmployeeId: 'emp-ben' });
    expect(r.state.orders.o1!.ownerId).toBe('emp-ben');
    expect(r.events).toContainEqual({ type: 'audit', audit: expect.objectContaining({ action: 'order.transferred', before: { ownerId: 'emp-anna' }, after: { ownerId: 'emp-ben' } }) });
    expect(run(r.state, { type: 'order.transfer', orderId: 'o1', toEmployeeId: 'emp-anna' })).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED' } });
  });

  it('[POS-004] Bestellung ohne gesendete Positionen stornieren gibt den Tisch frei; mit gesendeten nicht', () => {
    const r = ok(opened(), { type: 'order.cancel', orderId: 'o1', reason: 'Clients partis' });
    expect(r.state.orders.o1!.status).toBe('CANCELLED');
    expect(r.state.tables.t4).toMatchObject({ status: 'CLEANING', orderIds: [] });
    expect(run(sentBurger(), { type: 'order.cancel', orderId: 'o1', reason: 'x' })).toMatchObject({ ok: false, error: { code: 'ORDER_HAS_SENT_LINES' } });
  });
});

describe('[TST-047] [POS-014] [PRV-011] Allergiehinweise', () => {
  it('[POS-014] Hinweis für Tisch und Sitzplatz; erscheint auf jedem Bon', () => {
    let s = opened();
    s = ok(s, { type: 'order.setAllergyNote', orderId: 'o1', seat: 2, note: 'Sans gluten (cœliaque)' }).state;
    s = ok(s, { type: 'order.setAllergyNote', orderId: 'o1', seat: null, note: 'Fruits à coque' }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('l1') }).state;
    const r = ok(s, { type: 'order.send', orderId: 'o1', sendId: 's1', lineIds: null });
    expect(tickets(r.events)[0]!.allergyNotes).toEqual([{ seat: null, note: 'Fruits à coque' }, { seat: 2, note: 'Sans gluten (cœliaque)' }]);
    const cleared = ok(r.state, { type: 'order.setAllergyNote', orderId: 'o1', seat: 2, note: null });
    expect(cleared.state.orders.o1!.allergyNotes).toEqual([{ seat: null, note: 'Fruits à coque' }]);
  });
});

describe('[TST-047] [POS-019] [OFF-008] Szenario 7: zwei Geräte bearbeiten denselben Tisch', () => {
  it('[POS-019] Hinzufügen von zwei Geräten ist additiv; Ändern einer inzwischen gesendeten Position wird abgelehnt', () => {
    let s = opened();
    // Gerät A und B fügen gleichzeitig hinzu (beide Befehle auf demselben Stand erzeugt)
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: line('a1') }).state;
    s = ok(s, { type: 'order.addLine', orderId: 'o1', line: beer('b1') }, undefined, { actorId: 'emp-ben' }).state;
    expect(s.orders.o1!.lines.map((l) => l.lineId)).toEqual(['a1', 'b1']);
    // A sendet, B will danach die Menge ändern → abgelehnt, B sieht den aktuellen Stand
    s = ok(s, { type: 'order.send', orderId: 'o1', sendId: 'sA', lineIds: null }).state;
    const r = run(s, { type: 'order.updateLine', orderId: 'o1', lineId: 'a1', changes: { quantity: 3 } }, undefined, { actorId: 'emp-ben' });
    expect(r).toMatchObject({ ok: false, error: { code: 'LINE_ALREADY_SENT', details: { lineId: 'a1' } } });
    expect(s.orders.o1!.lines[0]!.quantity).toBe(1);
  });
});
