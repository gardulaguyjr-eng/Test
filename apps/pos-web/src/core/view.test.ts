import { orderTotals, type Command, type CommandEnvelope, createLocationState } from '@boho/domain';
import { ROLE_TEMPLATES } from '@boho/permissions';
import { describe, expect, it } from 'vitest';
import { CatalogView } from './catalog.js';
import { formatCents, formatTime, minutesSince } from './format.js';
import { catalog, G_COOK, LOC, O_RARE, P_BEER, P_BURGER, T1 } from './test-fixtures.js';
import { authorizerFor, optimisticState, precheck } from './view.js';

let n = 0;
const env = (command: Command, actorId = 'anna'): CommandEnvelope => ({ eventId: `0190f3a0-0000-7000-8000-${String(++n).padStart(12, '0')}`, schemaVersion: 1, issuedAt: '2026-12-21T11:00:00.000Z', deviceId: 'd1', actorId, approvedBy: null, command });
const grants = (role: 'SERVICE' | 'MANAGER' | 'KITCHEN') => ROLE_TEMPLATES.find((r) => r.key === role)!.grants.map((p) => ({ key: p.key, constraints: p.constraints ?? null }));
const at = new Date('2026-12-21T11:00:00Z');

describe('[TST-051] [NFR-001] [OFF-004] Vorläufige Anzeige der Kasse', () => {
  it('wendet ausstehende Befehle mit derselben Domänenlogik an; Vorprüfung erkennt Freigabe und fehlende Rechte', () => {
    const v = new CatalogView(catalog, 'fr');
    const base = createLocationState(LOC, [T1]);
    const service = authorizerFor(grants('SERVICE'));
    const orderId = 'o-1';
    const open = env({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null });
    const beer = v.buildLine({ lineId: 'l-1', productId: P_BEER, variantId: null, quantity: 2, selections: [], courseId: null, order: { tableIds: [T1], serviceType: 'TABLE' }, soldOut: {}, at });
    const burger = v.buildLine({ lineId: 'l-2', productId: P_BURGER, variantId: null, quantity: 1, selections: [{ groupId: G_COOK, optionId: O_RARE }], courseId: null, order: { tableIds: [T1], serviceType: 'TABLE' }, soldOut: {}, at });
    if (!beer.ok || !burger.ok) throw new Error('fixture');
    const pending = [open, env({ type: 'order.addLine', orderId, line: beer.line }), env({ type: 'order.addLine', orderId, line: burger.line }), env({ type: 'order.send', orderId, sendId: 's-1', lineIds: null })];
    const r = optimisticState(base, pending, service);
    expect(r.failed).toEqual([]);
    expect(r.state.tables[T1]!.status).toBe('OCCUPIED');
    expect(orderTotals(r.state.orders[orderId]!).totalCents).toBe(2 * 450 + 1850);
    expect(base.tables[T1]!.status).toBe('FREE'); // Basiszustand unverändert

    // Zweiter Tisch-Öffner (z. B. anderes Gerät war schneller): Befehl scheitert, Rest bleibt sichtbar
    const again = optimisticState(r.state, [env({ type: 'order.open', orderId: 'o-2', serviceType: 'TABLE', tableIds: [T1], guestCount: 1, customerName: null, pickupAt: null })], service);
    expect(again.failed).toHaveLength(1);

    // Storno einer fremden Position braucht Freigabe; Küche darf gar nicht stornieren
    const voidLine = env({ type: 'order.voidLine', orderId, lineId: 'l-1', quantity: 1, reason: 'Gast' }, 'ben');
    expect(precheck(r.state, voidLine, service)?.code).toBe('APPROVAL_REQUIRED');
    expect(precheck(r.state, voidLine, authorizerFor(grants('KITCHEN')))?.code).toBe('FORBIDDEN');
    expect(precheck(r.state, voidLine, authorizerFor(grants('MANAGER')))).toBeNull();
    expect(precheck(r.state, env({ type: 'order.voidLine', orderId, lineId: 'l-1', quantity: 1, reason: 'Gast' }), service)).toBeNull();
  });
});

describe('[TST-051] [DB-005] [GEN-004] Anzeigeformate', () => {
  it('Beträge exakt aus Cent, Zeiten in Europe/Luxembourg', () => {
    expect(formatCents(2300, 'fr')).toBe('23,00\u00a0€');
    expect(formatCents(5, 'de')).toBe('0,05\u00a0€');
    expect(formatCents(-123456, 'en')).toBe('-€1,234.56');
    expect(formatCents(900719925474099, 'de')).toBe('9.007.199.254.740,99\u00a0€');
    expect(() => formatCents(1.5, 'fr')).toThrow(RangeError);
    expect(formatTime('2026-07-01T10:05:00Z', 'fr')).toBe('12:05');
    expect(formatTime('2026-12-21T10:05:00Z', 'de')).toBe('11:05');
    expect(minutesSince('2026-12-21T10:00:00Z', Date.parse('2026-12-21T10:42:30Z'))).toBe(42);
    expect(minutesSince(null, 0)).toBeNull();
  });
});
