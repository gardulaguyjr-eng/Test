import { describe, expect, it } from 'vitest';
import { commandEnvelopeSchema, commandSchema } from './commands.js';

const U = (n: number) => `0190f3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const product = { productId: U(1), variantId: null, sku: 'DEMO-1', name: 'Burger Démo', kitchenName: 'BURGER', taxClassId: U(2), stationId: U(3), allergenKeys: ['gluten'], unitPriceCents: 1850, priceListId: U(4), openItem: false, manualPrice: false };
const addLine = {
  type: 'order.addLine',
  orderId: U(10),
  line: { lineId: U(11), product, quantity: 2, modifiers: [], note: null, kitchenNote: ' sans oignons ', seat: 1, courseId: null, hold: false, components: null },
};
const envelope = (command: unknown, o: Record<string, unknown> = {}) => ({ eventId: U(99), schemaVersion: 1, issuedAt: '2026-12-20T18:00:00.000Z', deviceId: U(20), actorId: U(21), approvedBy: null, command, ...o });

describe('[TST-047] [OFF-003] [OFF-021] [SEC-006] Schema der Bestellbefehle', () => {
  it('[OFF-003] gültiger Befehl wird angenommen und Texte getrimmt', () => {
    const r = commandEnvelopeSchema.parse(envelope(addLine));
    expect(r.command).toMatchObject({ type: 'order.addLine', line: { kitchenNote: 'sans oignons' } });
  });

  it('[OFF-021] unbekannte Schemaversion wird abgelehnt', () => {
    expect(commandEnvelopeSchema.safeParse(envelope(addLine, { schemaVersion: 2 })).success).toBe(false);
  });

  it('[SEC-006] unbekannte Felder, unbekannte Befehle und ungültige IDs werden abgelehnt', () => {
    expect(commandEnvelopeSchema.safeParse(envelope(addLine, { extra: 1 })).success).toBe(false);
    expect(commandSchema.safeParse({ ...addLine, price: 0 }).success).toBe(false);
    expect(commandSchema.safeParse({ type: 'order.pay', orderId: U(10) }).success).toBe(false);
    expect(commandSchema.safeParse({ type: 'order.removeLine', orderId: 'abc', lineId: U(1) }).success).toBe(false);
  });

  it('[SEC-006] Grenzen: Menge, Preis, Texte, Rabatt, Zeitstempel', () => {
    const bad = (line: Record<string, unknown>) => commandSchema.safeParse({ ...addLine, line: { ...addLine.line, ...line } }).success;
    expect(bad({ quantity: 0 })).toBe(false);
    expect(bad({ quantity: 1.5 })).toBe(false);
    expect(bad({ note: 'x'.repeat(201) })).toBe(false);
    expect(bad({ product: { ...product, unitPriceCents: -1 } })).toBe(false);
    expect(bad({ product: { ...product, unitPriceCents: 18.5 } })).toBe(false);
    expect(bad({ product: { ...product, allergenKeys: ['unbekannt'] } })).toBe(false);
    expect(commandSchema.safeParse({ type: 'order.setDiscount', orderId: U(10), discount: { kind: 'PERCENT', bp: 10_001 }, reason: 'x' }).success).toBe(false);
    expect(commandSchema.safeParse({ type: 'order.voidLine', orderId: U(10), lineId: U(11), quantity: 1, reason: '   ' }).success).toBe(false);
    expect(commandEnvelopeSchema.safeParse(envelope(addLine, { issuedAt: '20.12.2026 18:00' })).success).toBe(false);
  });

  it('[OFF-003] alle übrigen Befehlstypen haben ein gültiges Beispiel', () => {
    const samples = [
      { type: 'order.open', orderId: U(10), serviceType: 'TABLE', tableIds: [U(30)], guestCount: 4, customerName: null, pickupAt: null },
      { type: 'order.setGuests', orderId: U(10), guestCount: 3 },
      { type: 'order.updateLine', orderId: U(10), lineId: U(11), changes: { quantity: 3 } },
      { type: 'order.holdLines', orderId: U(10), lineIds: [U(11)], held: true },
      { type: 'order.send', orderId: U(10), sendId: U(40), lineIds: null },
      { type: 'order.fireCourse', orderId: U(10), sendId: U(41), courseId: U(5) },
      { type: 'order.resend', orderId: U(10), sendId: U(42), ofSendId: U(40) },
      { type: 'order.returnLine', orderId: U(10), lineId: U(11), quantity: 1, reason: 'Réclamation' },
      { type: 'order.setLineDiscount', orderId: U(10), lineId: U(11), discount: { kind: 'AMOUNT', cents: 200 }, reason: 'Geste' },
      { type: 'order.setAllergyNote', orderId: U(10), seat: null, note: 'Arachides' },
      { type: 'order.move', orderId: U(10), toTableIds: [U(31)] },
      { type: 'order.moveLines', orderId: U(10), lineIds: [U(11)], toOrderId: U(12) },
      { type: 'order.merge', orderId: U(10), intoOrderId: U(12) },
      { type: 'order.transfer', orderId: U(10), toEmployeeId: U(22) },
      { type: 'order.cancel', orderId: U(10), reason: 'Clients partis' },
      { type: 'table.setStatus', tableId: U(30), status: 'FREE' },
    ];
    for (const s of samples) expect(commandSchema.safeParse(s).error).toBeUndefined();
  });
});
