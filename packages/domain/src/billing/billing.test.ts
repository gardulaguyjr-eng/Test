import { describe, expect, it } from 'vitest';
import type { Order, OrderLine } from '../order/types.js';
import { DomainError } from '../tax.js';
import {
  addFractions,
  billableLines,
  billAmount,
  billingProgress,
  billItems,
  billRemaining,
  billSeat,
  canonicalJson,
  compareFractions,
  creditableCents,
  creditNoteLines,
  equalSplitAmounts,
  fraction,
  invoiceLinesFromPart,
  invoiceTotals,
  partGrossCents,
  remainingCents,
  remainingShares,
  saleContextOf,
  subFractions,
  type BillPart,
  type InvoiceSnapshot,
} from './index.js';

// ------------------------------------------------------------------ fiktive Testdaten
const RATES: Record<string, number> = { 'tax-food': 300, 'tax-wine': 1700, 'tax-soft': 300, 'tax-alc': 1700 };
const rate = (id: string) => RATES[id]!;

function ln(lineId: string, o: Partial<OrderLine> & { price?: number; tax?: string; name?: string } = {}): OrderLine {
  const { price = 1850, tax = 'tax-food', name = 'Burger Démo', ...rest } = o;
  return {
    lineId,
    product: { productId: `p-${lineId}`, variantId: null, sku: null, name, kitchenName: name, taxClassId: tax, stationId: null, allergenKeys: [], unitPriceCents: price, priceListId: null, openItem: false, manualPrice: false },
    quantity: 1,
    modifiers: [],
    note: null,
    kitchenNote: null,
    seat: null,
    courseId: null,
    kitchen: 'SENT',
    components: null,
    voidedQuantity: 0,
    returnedQuantity: 0,
    discount: null,
    addedBy: 'emp-anna',
    addedAt: '2026-12-21T18:00:00Z',
    sentAt: '2026-12-21T18:00:00Z',
    ...rest,
  };
}
function order(lines: OrderLine[], o: Partial<Order> = {}): Order {
  return {
    orderId: 'o1', number: 7, serviceType: 'TABLE', tableIds: ['t4'], guestCount: 4, customerName: null, pickupAt: null, status: 'OPEN',
    ownerId: 'emp-anna', openedAt: '2026-12-21T18:00:00Z', lastActivityAt: '2026-12-21T18:00:00Z', lines, discount: null, allergyNotes: [], sends: [], version: 1, ...o,
  };
}
const sumShares = (part: BillPart) => (part.mode === 'AMOUNT' ? part.shares : part.lines.flatMap((l) => l.shares)).reduce((s, x) => s + x.grossCents, 0);
const byClass = (parts: BillPart[]) => {
  const m: Record<string, number> = {};
  for (const p of parts) for (const s of p.mode === 'AMOUNT' ? p.shares : p.lines.flatMap((l) => l.shares)) m[s.taxClassId] = (m[s.taxClassId] ?? 0) + s.grossCents;
  return m;
};
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ Tests
describe('[TST-054] [INV-003] Bruchteile', () => {
  it('kürzt, addiert, vergleicht und lehnt Ungültiges ab', () => {
    expect(fraction(2, 6)).toEqual({ num: 1, den: 3 });
    expect(addFractions(fraction(1, 3), fraction(1, 6))).toEqual({ num: 1, den: 2 });
    expect(subFractions(fraction(1), fraction(1, 4))).toEqual({ num: 3, den: 4 });
    expect(compareFractions(fraction(1, 3), fraction(1, 2))).toBe(-1);
    expect(() => fraction(1, 0)).toThrow(DomainError);
    expect(() => fraction(-1, 2)).toThrow(DomainError);
    expect(() => subFractions(fraction(1, 4), fraction(1, 2))).toThrow(DomainError);
    expect(() => fraction(1, 2_000_000)).toThrow(DomainError);
  });
});

describe('[TST-054] [INV-003] [TAX-009] Abrechenbare Positionen', () => {
  it('ohne Stornomengen, mit Positions- und anteiligem Bestellrabatt; Summe = Bestellsumme', () => {
    const o = order(
      [
        ln('l1', { quantity: 2 }), // 37,00
        ln('l2', { price: 2400, tax: 'tax-wine', name: 'Vin Démo', discount: { discount: { kind: 'PERCENT', bp: 1000 }, reason: 'Stammgast' } }), // 24,00 − 2,40
        ln('l3', { quantity: 3, voidedQuantity: 3, price: 450 }),
        ln('l4', { quantity: 3, returnedQuantity: 1, price: 450, tax: 'tax-alc', name: 'Bière' }), // 9,00
      ],
      { discount: { discount: { kind: 'AMOUNT', cents: 500 }, reason: 'Geste' } },
    );
    const lines = billableLines(o);
    expect(lines.map((l) => l.lineId)).toEqual(['l1', 'l2', 'l4']);
    expect(lines.map((l) => l.quantity)).toEqual([2, 1, 2]);
    const total = 3700 + 2160 + 900 - 500;
    expect(lines.reduce((s, l) => s + l.grossCents, 0)).toBe(total);
    // Bestellrabatt 5,00 anteilig 3700 : 2160 : 900
    expect(lines.map((l) => l.discountCents)).toEqual([274, 240 + 160, 66]);
    for (const l of lines) {
      expect(l.grossBeforeDiscountCents - l.discountCents).toBe(l.grossCents);
      expect(l.shares.reduce((s, x) => s + x.grossCents, 0)).toBe(l.grossCents);
    }
    expect(lines[0]!.unitPriceCents).toBe(1850);
  });

  it('[TAX-005] Menü: anteilig nach Einzelpreisen der Bestandteile (DEC-063), sonst Klasse des Menüs', () => {
    const comp = (id: string, tax: string, ref: number | undefined) => ({
      componentId: id, slotId: `s-${id}`, product: { productId: `p-${id}`, variantId: null, name: id, kitchenName: id, taxClassId: tax, stationId: null, allergenKeys: [], ...(ref === undefined ? {} : { referencePriceCents: ref }) },
      surchargeCents: 0, modifiers: [], courseId: null, kitchen: 'SENT' as const, sentAt: null,
    });
    const menu = (refs: (number | undefined)[], split?: 'MENU_TAX_CLASS') =>
      ln('m1', {
        price: 4500, tax: 'tax-food', name: 'Menu Démo',
        product: { productId: 'p-menu', variantId: null, sku: null, name: 'Menu Démo', kitchenName: 'MENU', taxClassId: 'tax-food', stationId: null, allergenKeys: [], unitPriceCents: 4500, priceListId: null, openItem: false, manualPrice: false, ...(split ? { menuTaxSplit: split } : {}) },
        components: [comp('entree', 'tax-food', refs[0]), comp('plat', 'tax-food', refs[1]), comp('vin', 'tax-wine', refs[2])],
      });
    const [a] = billableLines(order([menu([1200, 2800, 1000])]));
    expect(a!.shares).toEqual([{ taxClassId: 'tax-food', grossCents: 3600 }, { taxClassId: 'tax-wine', grossCents: 900 }]);
    expect(billableLines(order([menu([1200, 2800, 1000], 'MENU_TAX_CLASS')]))[0]!.shares).toEqual([{ taxClassId: 'tax-food', grossCents: 4500 }]);
    expect(billableLines(order([menu([1200, undefined, 1000])]))[0]!.shares).toEqual([{ taxClassId: 'tax-food', grossCents: 4500 }]);
  });
});

describe('[TST-054] [INV-003] Teilen nach Sitzplatz, Artikeln und Bruchteilen', () => {
  const o = order([ln('l1', { seat: 1 }), ln('l2', { seat: 2, price: 2400, tax: 'tax-wine' }), ln('l3', { quantity: 3, price: 333, tax: 'tax-soft' }), ln('l4', { seat: 1, price: 450, tax: 'tax-alc' })]);
  const lines = billableLines(o);
  const total = 1850 + 2400 + 999 + 450;

  it('[INV-002] ganze Rechnung auf einmal', () => {
    const part = billRemaining(lines, billingProgress([]));
    expect(partGrossCents(part)).toBe(total);
    expect(remainingCents(lines, billingProgress([part]))).toBe(0);
    expect(() => billRemaining(lines, billingProgress([part]))).toThrow(/nothing open/);
  });

  it('nach Sitzplatz, dann Rest; nichts doppelt', () => {
    const p1 = billSeat(lines, billingProgress([]), 1);
    expect(p1.mode === 'ITEMS' && p1.lines.map((l) => l.lineId)).toEqual(['l1', 'l4']);
    expect(partGrossCents(p1)).toBe(2300);
    expect(() => billSeat(lines, billingProgress([p1]), 1)).toThrow(DomainError);
    const p2 = billRemaining(lines, billingProgress([p1]));
    expect(partGrossCents(p1) + partGrossCents(p2)).toBe(total);
    expect(byClass([p1, p2])).toEqual({ 'tax-food': 1850, 'tax-wine': 2400, 'tax-soft': 999, 'tax-alc': 450 });
  });

  it('Bruchteile einer Position: 1/3 + 1/3 + 1/3 und halbe Einheit; Summe exakt', () => {
    const parts: BillPart[] = [];
    for (const f of [fraction(1, 3), fraction(1, 6), fraction(1, 6), fraction(1, 3)]) {
      parts.push(billItems(lines, billingProgress(parts), [{ lineId: 'l3', fraction: f }]));
    }
    expect(parts.map(partGrossCents)).toEqual([333, 167, 166, 333]);
    expect(parts.reduce((s, p) => s + partGrossCents(p), 0)).toBe(999);
    expect(() => billItems(lines, billingProgress(parts), [{ lineId: 'l3', fraction: fraction(1, 100) }])).toThrow(/exceeds/);
    const mid = billingProgress(parts.slice(0, 2));
    expect(() => billItems(lines, mid, [{ lineId: 'l3', fraction: fraction(2, 3) }])).toThrow(/exceeds/);
  });

  it('lehnt doppelte, unbekannte und leere Auswahl ab', () => {
    const p = billingProgress([]);
    expect(() => billItems(lines, p, [])).toThrow(/empty/);
    expect(() => billItems(lines, p, [{ lineId: 'x' }])).toThrow(/unknown/);
    expect(() => billItems(lines, p, [{ lineId: 'l1' }, { lineId: 'l1' }])).toThrow(/twice/);
    expect(() => billItems(lines, p, [{ lineId: 'l1', fraction: fraction(0) }])).toThrow(/exceeds/);
  });

  it('Rabatt wird nie negativ, auch bei ungünstigen Bruchteilen', () => {
    const d = billableLines(order([ln('l1', { price: 3, discount: { discount: { kind: 'AMOUNT', cents: 1 }, reason: 'x' } })]));
    const parts: BillPart[] = [];
    for (let i = 0; i < 4; i++) parts.push(billItems(d, billingProgress(parts), [{ lineId: 'l1', fraction: fraction(1, 4) }]));
    for (const p of parts) {
      if (p.mode !== 'ITEMS') throw new Error('items');
      expect(p.lines[0]!.discountCents).toBeGreaterThanOrEqual(0);
      expect(p.lines[0]!.grossCents).toBeGreaterThanOrEqual(0);
    }
    expect(parts.reduce((s, p) => s + (p.mode === 'ITEMS' ? p.lines[0]!.discountCents : 0), 0)).toBe(1);
    expect(parts.reduce((s, p) => s + partGrossCents(p), 0)).toBe(2);
  });
});

describe('[TST-054] [INV-003] Teilen gleichmäßig und nach Betrag (Q-LEG-12, DEC-065)', () => {
  const lines = billableLines(order([ln('l1', { price: 3333 }), ln('l2', { price: 2000, tax: 'tax-wine' }), ln('l3', { price: 1001, tax: 'tax-alc' })]));
  const total = 6334;

  it('gleichmäßig auf 3: höchstens 1 Cent Unterschied, Steuer je Klasse exakt', () => {
    const amounts = equalSplitAmounts(total, 3);
    expect(amounts).toEqual([2112, 2111, 2111]);
    const parts: BillPart[] = [];
    for (const a of amounts) parts.push(billAmount(lines, billingProgress(parts), a));
    expect(byClass(parts)).toEqual({ 'tax-food': 3333, 'tax-wine': 2000, 'tax-alc': 1001 });
    for (const p of parts) expect(sumShares(p)).toBe(partGrossCents(p));
    expect(remainingCents(lines, billingProgress(parts))).toBe(0);
  });

  it('frei gewählter Betrag, Rest danach; nach Betrag keine Positionsauswahl mehr', () => {
    const p1 = billAmount(lines, billingProgress([]), 2000);
    expect(() => billItems(lines, billingProgress([p1]), [{ lineId: 'l1' }])).toThrow(/after an amount split/);
    const p2 = billRemaining(lines, billingProgress([p1]));
    expect(p2.mode).toBe('AMOUNT');
    expect(partGrossCents(p2)).toBe(total - 2000);
    expect(byClass([p1, p2])).toEqual({ 'tax-food': 3333, 'tax-wine': 2000, 'tax-alc': 1001 });
  });

  it('nach Positionen, dann der Rest gleichmäßig', () => {
    const p1 = billItems(lines, billingProgress([]), [{ lineId: 'l2' }]);
    const rest = remainingCents(lines, billingProgress([p1]));
    expect(rest).toBe(4334);
    const parts: BillPart[] = [p1];
    for (const a of equalSplitAmounts(rest, 2)) parts.push(billAmount(lines, billingProgress(parts), a));
    expect(byClass(parts)).toEqual({ 'tax-food': 3333, 'tax-wine': 2000, 'tax-alc': 1001 });
    expect(remainingShares(lines, billingProgress(parts)).every((s) => s.grossCents === 0)).toBe(true);
  });

  it('lehnt ungültige Beträge und Personenzahlen ab', () => {
    expect(() => billAmount(lines, billingProgress([]), 0)).toThrow(DomainError);
    expect(() => billAmount(lines, billingProgress([]), total + 1)).toThrow(DomainError);
    expect(() => billAmount(lines, billingProgress([]), 10.5)).toThrow(DomainError);
    expect(() => equalSplitAmounts(total, 1)).toThrow(DomainError);
    expect(() => equalSplitAmounts(total, 100)).toThrow(DomainError);
    expect(() => equalSplitAmounts(2, 3)).toThrow(DomainError);
  });
});

describe('[TST-054] [INV-003] Zufallsprüfung: jede Teilungsfolge ergibt exakt die Bestellsumme', () => {
  it('2 000 zufällige Bestellungen und Teilungsfolgen (fester Startwert)', () => {
    const rnd = mulberry32(20261221);
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const classes = Object.keys(RATES);
    for (let n = 0; n < 2000; n++) {
      const lines0 = Array.from({ length: int(1, 6) }, (_, i) =>
        ln(`l${i}`, {
          price: int(0, 9999), quantity: int(1, 4), seat: int(0, 3) || null, tax: classes[int(0, 3)]!,
          ...(rnd() < 0.3 ? { discount: { discount: rnd() < 0.5 ? { kind: 'PERCENT' as const, bp: int(1, 10_000) } : { kind: 'AMOUNT' as const, cents: 1 }, reason: 'x' } } : {}),
        }),
      ).filter((l) => l.product.unitPriceCents * l.quantity > 0 || !l.discount);
      const o = order(lines0, rnd() < 0.3 ? { discount: { discount: { kind: 'PERCENT', bp: int(1, 5000) }, reason: 'x' } } : {});
      const lines = billableLines(o);
      const expectedByClass: Record<string, number> = {};
      for (const l of lines) for (const s of l.shares) expectedByClass[s.taxClassId] = (expectedByClass[s.taxClassId] ?? 0) + s.grossCents;
      const total = lines.reduce((s, l) => s + l.grossCents, 0);
      const parts: BillPart[] = [];
      for (let step = 0; step < 8 && remainingCents(lines, billingProgress(parts)) > 0; step++) {
        const progress = billingProgress(parts);
        const open = remainingCents(lines, progress);
        const r = rnd();
        if (!progress.amountMode && r < 0.5) {
          const candidates = lines.filter((l) => compareFractions(subFractions(fraction(1), progress.lines.get(l.lineId)?.fraction ?? fraction(0)), fraction(0)) > 0);
          const l = candidates[int(0, candidates.length - 1)]!;
          const openF = subFractions(fraction(1), progress.lines.get(l.lineId)?.fraction ?? fraction(0));
          const f = rnd() < 0.5 ? openF : fraction(openF.num, openF.den * int(1, 3));
          parts.push(billItems(lines, progress, [{ lineId: l.lineId, fraction: f }]));
        } else if (open > 0) {
          parts.push(billAmount(lines, progress, int(1, open)));
        }
      }
      if (remainingCents(lines, billingProgress(parts)) > 0) parts.push(billRemaining(lines, billingProgress(parts)));
      expect(parts.reduce((s, p) => s + partGrossCents(p), 0)).toBe(total);
      const got = byClass(parts);
      for (const k of Object.keys(expectedByClass)) expect(got[k] ?? 0).toBe(expectedByClass[k]);
      for (const p of parts) {
        expect(sumShares(p)).toBe(partGrossCents(p));
        expect(partGrossCents(p)).toBeGreaterThanOrEqual(0);
        if (p.mode === 'ITEMS') for (const l of p.lines) expect(l.discountCents).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

// ------------------------------------------------------------------ Belege und Gutschriften
function snapshot(lines: ReturnType<typeof invoiceLinesFromPart>, o: Partial<InvoiceSnapshot> = {}): InvoiceSnapshot {
  const totals = invoiceTotals(lines, 'PER_RATE');
  return {
    schemaVersion: 1, invoiceId: 'inv-1', type: 'RECEIPT', number: 'T-2026-000001', sequenceId: 'seq-1', sequenceNo: 1, training: false,
    tenantId: 'ten-1', locationId: 'loc-1', businessDate: '2026-12-21', issuedAt: '2026-12-21T21:00:00Z', issuedBy: 'emp-anna', deviceId: 'tab-1', locale: 'fr',
    order: { orderId: 'o1', number: 7, serviceType: 'TABLE', tableIds: ['t4'], guestCount: 4 }, saleContext: 'DINE_IN', splitMode: 'ITEMS', splitPart: null, corrects: null,
    issuer: { name: 'Restaurant Démo SARL', addressLines: ['1, rue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU00000000', extra: {} }, customer: null,
    lines, taxRounding: 'PER_RATE', ...totals, payments: [], tipCents: 0, previousHash: null, ...o,
  };
}

describe('[TST-054] [INV-002] [TAX-006] [TAX-010] Belegzeilen und Steuerzusammenfassung', () => {
  const lines = billableLines(order([ln('l1', { quantity: 2 }), ln('l2', { price: 2400, tax: 'tax-wine', name: 'Vin Démo' })]));

  it('Zeilen mit Satz aus dem Resolver, Zusammenfassung je Satz', () => {
    const il = invoiceLinesFromPart(lines, billRemaining(lines, billingProgress([])), rate);
    expect(il.map((l) => [l.name, l.quantity, l.grossCents, l.taxes])).toEqual([
      ['Burger Démo', { num: 2, den: 1 }, 3700, [{ taxClassId: 'tax-food', rateBp: 300, grossCents: 3700 }]],
      ['Vin Démo', { num: 1, den: 1 }, 2400, [{ taxClassId: 'tax-wine', rateBp: 1700, grossCents: 2400 }]],
    ]);
    const t = invoiceTotals(il, 'PER_RATE');
    expect(t.taxSummary).toEqual([
      { rateBp: 300, grossCents: 3700, netCents: 3592, taxCents: 108 },
      { rateBp: 1700, grossCents: 2400, netCents: 2051, taxCents: 349 },
    ]);
    expect(t).toMatchObject({ totalGrossCents: 6100, totalNetCents: 5643, totalTaxCents: 457 });
  });

  it('Anteilszeile bei Teilung nach Betrag; halbe Einheit als Bruch', () => {
    const a = invoiceLinesFromPart(lines, billAmount(lines, billingProgress([]), 1000), rate);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: 'SHARE', lineId: null, name: null, grossCents: 1000 });
    const h = invoiceLinesFromPart(lines, billItems(lines, billingProgress([]), [{ lineId: 'l1', fraction: fraction(1, 4) }]), rate);
    expect(h[0]).toMatchObject({ quantity: { num: 1, den: 2 }, fraction: { num: 1, den: 4 }, grossCents: 925 });
  });

  it('Verkaufsart: Take-away getrennt, Tisch und Theke = vor Ort', () => {
    expect([saleContextOf('TABLE'), saleContextOf('COUNTER'), saleContextOf('TAKEAWAY')]).toEqual(['DINE_IN', 'DINE_IN', 'TAKEAWAY']);
  });
});

describe('[TST-054] [INV-010] [INV-011] [TAX-010] Gutschriften', () => {
  const lines = billableLines(order([ln('l1', { quantity: 2 }), ln('l2', { price: 2400, tax: 'tax-wine', name: 'Vin Démo' }), ln('l3', { price: 999, tax: 'tax-soft' })]));
  const original = snapshot(invoiceLinesFromPart(lines, billRemaining(lines, billingProgress([])), rate));
  const credit = (lines: ReturnType<typeof invoiceLinesFromPart>, splitMode: 'ITEMS' | 'AMOUNT', n: number) =>
    snapshot(lines, { invoiceId: `cn-${n}`, type: 'CREDIT_NOTE', splitMode, corrects: { invoiceId: 'inv-1', number: original.number } });

  it('vollständige Gutschrift: negativ, gleiche Sätze, Summe null', () => {
    const c = creditNoteLines(original, [], { kind: 'FULL' });
    const cn = credit(c.lines, c.splitMode, 1);
    expect(cn.totalGrossCents).toBe(-original.totalGrossCents);
    expect(cn.totalTaxCents).toBe(-original.totalTaxCents);
    expect(cn.taxSummary.map((r) => r.rateBp)).toEqual(original.taxSummary.map((r) => r.rateBp));
    expect(creditableCents(original, [cn])).toBe(0);
    expect(() => creditNoteLines(original, [cn], { kind: 'FULL' })).toThrow(/nothing open/);
    expect(() => creditNoteLines(cn, [], { kind: 'FULL' })).toThrow(/cannot be credited/);
  });

  it('Teilgutschrift einer Position (1 von 2 Burgern), dann Rest', () => {
    const c1 = creditNoteLines(original, [], { kind: 'LINES', lines: [{ index: 0, fraction: fraction(1, 2) }] });
    expect(c1.lines[0]).toMatchObject({ grossCents: -1850, quantity: { num: 1, den: 1 }, taxes: [{ taxClassId: 'tax-food', rateBp: 300, grossCents: -1850 }] });
    const cn1 = credit(c1.lines, c1.splitMode, 1);
    expect(creditableCents(original, [cn1])).toBe(original.totalGrossCents - 1850);
    expect(() => creditNoteLines(original, [cn1], { kind: 'LINES', lines: [{ index: 0, fraction: fraction(1) }] })).toThrow(/exceeds/);
    const c2 = creditNoteLines(original, [cn1], { kind: 'FULL' });
    const cn2 = credit(c2.lines, c2.splitMode, 2);
    expect(cn1.totalGrossCents + cn2.totalGrossCents).toBe(-original.totalGrossCents);
    expect(cn1.totalTaxCents + cn2.totalTaxCents).toBeGreaterThanOrEqual(-original.totalTaxCents - 1);
  });

  it('Teilgutschrift über einen Betrag, anteilig je Satz; nicht mehr als offen', () => {
    const c = creditNoteLines(original, [], { kind: 'AMOUNT', amountCents: 1000 });
    expect(c.splitMode).toBe('AMOUNT');
    expect(c.lines[0]!.grossCents).toBe(-1000);
    expect(c.lines[0]!.taxes.reduce((s, t) => s + t.grossCents, 0)).toBe(-1000);
    const cn = credit(c.lines, c.splitMode, 1);
    expect(() => creditNoteLines(original, [cn], { kind: 'AMOUNT', amountCents: original.totalGrossCents })).toThrow(DomainError);
    expect(() => creditNoteLines(original, [cn], { kind: 'LINES', lines: [{ index: 0 }] })).toThrow(/after an amount split/);
    const rest = creditNoteLines(original, [cn], { kind: 'FULL' });
    expect(rest.lines[0]!.grossCents).toBe(-(original.totalGrossCents - 1000));
  });
});

describe('[TST-054] [INV-009] Kanonisches JSON für Prüfsummen', () => {
  it('sortiert Schlüssel, lässt undefined weg, ist stabil', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'é'], c: undefined, d: { z: 0, y: -2 } })).toBe('{"a":[true,null,"é"],"b":1,"d":{"y":-2,"z":0}}');
    expect(canonicalJson({ x: 'e\u0301' })).toBe(canonicalJson({ x: 'é' }));
    const s = snapshot([]);
    expect(canonicalJson(s)).toBe(canonicalJson(JSON.parse(JSON.stringify(s))));
  });

  it('lehnt Kommazahlen, Zyklen und Sonderobjekte ab', () => {
    expect(() => canonicalJson({ a: 1.5 })).toThrow(DomainError);
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(DomainError);
    const c: Record<string, unknown> = {};
    c.self = c;
    expect(() => canonicalJson(c)).toThrow(/circular/);
    expect(() => canonicalJson({ d: new Date() })).toThrow(/plain objects/);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(/unsupported/);
    expect(canonicalJson([undefined])).toBe('[null]');
  });
});
