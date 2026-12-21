import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Order, OrderLine } from '../order/types.js';
import { resolveTaxRate, type TaxRateRule, type TaxRoundingMode } from '../tax.js';
import type { Discount } from '../pricing.js';
import {
  billableLines,
  billAmount,
  billingProgress,
  billItems,
  billRemaining,
  billSeat,
  equalSplitAmounts,
  fraction,
  invoiceLinesFromPart,
  invoiceTotals,
  remainingCents,
  saleContextOf,
  type BillPart,
} from './index.js';

/**
 * Steuer-Testkatalog (TAX-011, TST-041): Die erwarteten Werte stammen aus
 * `scripts/tax-catalog/generate.py` (unabhängige Rechnung in Python mit `decimal`); lesbare Fassung
 * für den Fiduciaire: `docs/compliance/tax-test-catalog.md`.
 */
interface CatalogDiscount { percentBp?: number; amount?: number }
interface CatalogLine {
  id: string; name: string; price: number; qty: number; taxClass: string; seat?: number; discount?: CatalogDiscount;
  menu?: { split: 'PROPORTIONAL' | 'MENU_TAX_CLASS'; components: { name: string; taxClass: string; ref: number }[] };
}
type Step =
  | { kind: 'rest' } | { kind: 'seat'; seat: number } | { kind: 'equal'; persons: number } | { kind: 'amount'; cents: number }
  | { kind: 'items'; lines: { id: string; num?: number; den?: number }[] };
interface CatalogCase {
  id: string; category: string; title: string; serviceType: 'TABLE' | 'COUNTER' | 'TAKEAWAY'; serviceDate: string; rounding: TaxRoundingMode;
  lines: CatalogLine[]; orderDiscount?: CatalogDiscount; steps?: Step[];
  expected: { parts: { totalGrossCents: number; taxSummary: { rateBp: number; grossCents: number; netCents: number; taxCents: number }[] }[] };
}
const catalog = JSON.parse(readFileSync(new URL('../../test-data/tax-catalog.json', import.meta.url), 'utf8')) as { rules: TaxRateRule[]; cases: CatalogCase[] };

const disc = (d: CatalogDiscount | undefined): { discount: Discount; reason: string } | null =>
  d ? { discount: d.percentBp !== undefined ? { kind: 'PERCENT', bp: d.percentBp } : { kind: 'AMOUNT', cents: d.amount! }, reason: 'Katalog' } : null;

function toOrder(c: CatalogCase): Order {
  const lines: OrderLine[] = c.lines.map((l) => ({
    lineId: l.id,
    product: {
      productId: `p-${l.id}`, variantId: null, sku: null, name: l.name, kitchenName: l.name, taxClassId: l.taxClass, stationId: null, allergenKeys: [],
      unitPriceCents: l.price, priceListId: null, openItem: false, manualPrice: false,
      ...(l.menu ? { menuTaxSplit: l.menu.split === 'PROPORTIONAL' ? 'PROPORTIONAL_REFERENCE_PRICE' as const : 'MENU_TAX_CLASS' as const } : {}),
    },
    quantity: l.qty, modifiers: [], note: null, kitchenNote: null, seat: l.seat ?? null, courseId: null, kitchen: 'SENT',
    components: l.menu
      ? l.menu.components.map((m, i) => ({
          componentId: `${l.id}-c${i}`, slotId: `slot-${i}`,
          product: { productId: `p-${l.id}-${i}`, variantId: null, name: m.name, kitchenName: m.name, taxClassId: m.taxClass, stationId: null, allergenKeys: [], referencePriceCents: m.ref },
          surchargeCents: 0, modifiers: [], courseId: null, kitchen: 'SENT', sentAt: null,
        }))
      : null,
    voidedQuantity: 0, returnedQuantity: 0, discount: disc(l.discount), addedBy: 'emp-katalog', addedAt: '2026-12-21T12:00:00Z', sentAt: null,
  }));
  return {
    orderId: `o-${c.id}`, number: 1, serviceType: c.serviceType, tableIds: [], guestCount: null, customerName: null, pickupAt: null, status: 'OPEN',
    ownerId: 'emp-katalog', openedAt: '2026-12-21T12:00:00Z', lastActivityAt: '2026-12-21T12:00:00Z', lines, discount: disc(c.orderDiscount), allergyNotes: [], sends: [], version: 1,
  };
}

function run(c: CatalogCase) {
  const order = toOrder(c);
  const lines = billableLines(order);
  const rate = (taxClassId: string) => resolveTaxRate(catalog.rules, { taxClassId, saleContext: saleContextOf(c.serviceType), serviceDate: c.serviceDate });
  const queue: Step[] = [...(c.steps ?? [{ kind: 'rest' }])];
  const parts: BillPart[] = [];
  const results = [];
  while (queue.length > 0) {
    const s = queue.shift()!;
    const progress = billingProgress(parts);
    if (s.kind === 'equal') {
      queue.unshift(...equalSplitAmounts(remainingCents(lines, progress), s.persons).map((cents): Step => ({ kind: 'amount', cents })));
      continue;
    }
    const part =
      s.kind === 'rest' ? billRemaining(lines, progress)
      : s.kind === 'seat' ? billSeat(lines, progress, s.seat)
      : s.kind === 'amount' ? billAmount(lines, progress, s.cents)
      : billItems(lines, progress, s.lines.map((x) => ({ lineId: x.id, ...(x.num !== undefined ? { fraction: fraction(x.num, x.den!) } : {}) })));
    parts.push(part);
    const t = invoiceTotals(invoiceLinesFromPart(lines, part, rate), c.rounding);
    results.push({ totalGrossCents: t.totalGrossCents, taxSummary: t.taxSummary.filter((r) => r.grossCents !== 0) });
  }
  return results;
}

describe('[TST-041] [TAX-011] [TAX-004] [TAX-005] [TAX-006] [TAX-009] [TAX-010] [INV-003] Steuer-Testkatalog', () => {
  it('enthält mindestens 50 Fälle aus allen Bereichen', () => {
    expect(catalog.cases.length).toBeGreaterThanOrEqual(50);
    expect(new Set(catalog.cases.map((c) => c.category))).toEqual(new Set(['Einzelposition', 'Mehrere Sätze', 'Rundungsverfahren', 'Positionsrabatt', 'Bestellrabatt', 'Offert', 'Menü', 'Verkaufsart', 'Satzwechsel', 'Teilung']));
    expect(new Set(catalog.cases.map((c) => c.id)).size).toBe(catalog.cases.length);
  });

  it.each(catalog.cases.map((c) => [`${c.id} ${c.title}`, c] as const))('%s', (_name, c) => {
    expect(run(c)).toEqual(c.expected.parts);
  });
});
