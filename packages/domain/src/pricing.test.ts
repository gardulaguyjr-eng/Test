import { describe, expect, it } from 'vitest';
import {
  allocateOrderDiscount,
  allocateProportionally,
  assertModifierGroup,
  checkAvailability,
  computeLine,
  computeMenuPrice,
  discountAmount,
  discountEquivalentBp,
  divRoundHalfAwayFromZero,
  DomainError,
  findOverlappingTaxRules,
  isDiscountWithinLimit,
  isInWindow,
  localMoment,
  modifierDeltaCents,
  mulDivRound,
  ON_THE_HOUSE,
  parseHhMm,
  resolvePrice,
  resolveTaxRate,
  splitGross,
  splitMenuForTax,
  summarizeTaxes,
  validateMenuSelection,
  validateModifierSelection,
  validateTimeWindow,
  type Discount,
  type MenuComponentSelection,
  type MenuSlotDef,
  type ModifierGroupDef,
  type ModifierSelection,
  type PriceListDef,
  type SaleContext,
  type TaxRateRule,
} from './index.js';

/**
 * Testkatalog Preisermittlung (TST-042). Alle Steuersätze, Preise und Bereiche sind frei erfundene
 * Testwerte (DEC-054), keine BOHO-Daten. Erwartete Beträge wurden unabhängig vom Code mit exakter
 * Dezimalrechnung (kaufmännische Rundung) bestimmt.
 */

const TZ = 'Europe/Luxembourg';

// ---------------------------------------------------------------------------------------------
// Preislisten
// ---------------------------------------------------------------------------------------------

const LISTS: PriceListDef[] = [
  {
    id: 'base',
    saleContext: 'ANY',
    priority: 0,
    prices: [
      { productId: 'beer', priceCents: 450 },
      { productId: 'wine', priceCents: 600 },
      { productId: 'burger', priceCents: 1650 },
      { productId: 'burger', variantId: 'xl', priceCents: 1950 },
      { productId: 'cola', priceCents: 350 },
    ],
  },
  { id: 'takeaway', saleContext: 'TAKEAWAY', priority: 10, prices: [{ productId: 'burger', priceCents: 1550 }] },
  { id: 'terrace', areaIds: ['terrace'], saleContext: 'ANY', priority: 10, prices: [{ productId: 'beer', priceCents: 500 }] },
  {
    id: 'happy-hour',
    saleContext: 'ANY',
    priority: 20,
    windows: [{ days: [1, 2, 3, 4, 5], from: '17:00', to: '19:00' }],
    prices: [
      { productId: 'beer', priceCents: 350 },
      { productId: 'cola', priceCents: 250 },
    ],
  },
  {
    id: 'late-night',
    saleContext: 'ANY',
    priority: 20,
    windows: [{ days: [5, 6], from: '23:00', to: '02:00' }],
    prices: [{ productId: 'beer', priceCents: 400 }],
  },
  {
    id: 'summer',
    saleContext: 'ANY',
    priority: 5,
    validFrom: '2026-06-01',
    validTo: '2026-08-31',
    prices: [{ productId: 'wine', priceCents: 550 }],
  },
  { id: 'bar-area', areaIds: ['bar'], saleContext: 'ANY', priority: 10, prices: [{ productId: 'cola', priceCents: 300 }] },
  { id: 'dine-in', saleContext: 'DINE_IN', priority: 10, prices: [{ productId: 'cola', priceCents: 320 }] },
];

interface PriceCase {
  name: string;
  productId: string;
  variantId?: string;
  areaId?: string;
  ctx?: SaleContext;
  /** UTC-Zeitpunkt; Kommentar nennt die Ortszeit Luxemburg */
  at: string;
  expected: [number, string] | null;
}

const PRICE_CASES: PriceCase[] = [
  { name: 'Grundpreis innen, Mittwoch 12:00', productId: 'beer', areaId: 'inside', at: '2026-12-16T11:00:00Z', expected: [450, 'base'] },
  { name: 'Bereichspreis Terrasse (CAT-009)', productId: 'beer', areaId: 'terrace', at: '2026-12-16T11:00:00Z', expected: [500, 'terrace'] },
  { name: 'Happy Hour schlägt Bereichspreis (Mi 17:30)', productId: 'beer', areaId: 'terrace', at: '2026-12-16T16:30:00Z', expected: [350, 'happy-hour'] },
  { name: 'Happy Hour Beginn einschließlich (Mi 17:00)', productId: 'beer', areaId: 'inside', at: '2026-12-16T16:00:00Z', expected: [350, 'happy-hour'] },
  { name: 'Happy Hour Ende ausschließlich (Mi 19:00)', productId: 'beer', areaId: 'inside', at: '2026-12-16T18:00:00Z', expected: [450, 'base'] },
  { name: 'kurz vor Happy Hour (Mi 16:59)', productId: 'beer', areaId: 'inside', at: '2026-12-16T15:59:00Z', expected: [450, 'base'] },
  { name: 'keine Happy Hour am Samstag', productId: 'beer', areaId: 'inside', at: '2026-12-19T16:30:00Z', expected: [450, 'base'] },
  { name: 'Spätpreis Freitag 23:30', productId: 'beer', at: '2026-12-18T22:30:00Z', expected: [400, 'late-night'] },
  { name: 'Spätpreis über Mitternacht (Sa 01:30, Fenster ab Freitag)', productId: 'beer', at: '2026-12-19T00:30:00Z', expected: [400, 'late-night'] },
  { name: 'Spätpreis Sonntag 01:30 (Fenster ab Samstag)', productId: 'beer', at: '2026-12-20T00:30:00Z', expected: [400, 'late-night'] },
  { name: 'kein Spätpreis Montag 01:30 (Sonntag nicht im Fenster)', productId: 'beer', at: '2026-12-21T00:30:00Z', expected: [450, 'base'] },
  { name: 'Spätpreis endet 02:00 (Sa 02:00)', productId: 'beer', at: '2026-12-19T01:00:00Z', expected: [450, 'base'] },
  { name: 'Restaurantpreis Burger', productId: 'burger', ctx: 'DINE_IN', at: '2026-12-16T11:00:00Z', expected: [1650, 'base'] },
  { name: 'Take-away-Preis Burger (CAT-009)', productId: 'burger', ctx: 'TAKEAWAY', at: '2026-12-16T11:00:00Z', expected: [1550, 'takeaway'] },
  { name: 'Variantenpreis XL (CAT-003)', productId: 'burger', variantId: 'xl', ctx: 'DINE_IN', at: '2026-12-16T11:00:00Z', expected: [1950, 'base'] },
  { name: 'Variante erbt nicht den Grundpreis einer höheren Liste', productId: 'burger', variantId: 'xl', ctx: 'TAKEAWAY', at: '2026-12-16T11:00:00Z', expected: [1950, 'base'] },
  { name: 'Variante ohne eigenen Preis nutzt Artikelpreis', productId: 'burger', variantId: 'kids', ctx: 'TAKEAWAY', at: '2026-12-16T11:00:00Z', expected: [1550, 'takeaway'] },
  { name: 'Saisonpreis im Sommer', productId: 'wine', at: '2026-07-15T10:00:00Z', expected: [550, 'summer'] },
  { name: 'Saisonpreis letzter Tag einschließlich (31.08. 23:30 Ortszeit)', productId: 'wine', at: '2026-08-31T21:30:00Z', expected: [550, 'summer'] },
  { name: 'nach Saisonende (01.09. 00:30 Ortszeit)', productId: 'wine', at: '2026-08-31T22:30:00Z', expected: [600, 'base'] },
  { name: 'gleiche Priorität: Bereich vor Verkaufsart', productId: 'cola', areaId: 'bar', ctx: 'DINE_IN', at: '2026-12-16T11:00:00Z', expected: [300, 'bar-area'] },
  { name: 'Verkaufsart-Liste innen', productId: 'cola', areaId: 'inside', ctx: 'DINE_IN', at: '2026-12-16T11:00:00Z', expected: [320, 'dine-in'] },
  { name: 'Take-away fällt auf Grundpreis zurück', productId: 'cola', ctx: 'TAKEAWAY', at: '2026-12-16T11:00:00Z', expected: [350, 'base'] },
  { name: 'Happy Hour an der Bar', productId: 'cola', areaId: 'bar', at: '2026-12-16T16:30:00Z', expected: [250, 'happy-hour'] },
  { name: 'Sommerzeit: Happy Hour 17:30 MESZ = 15:30 UTC', productId: 'beer', at: '2026-07-15T15:30:00Z', expected: [350, 'happy-hour'] },
  { name: 'Sommerzeit: 19:00 MESZ keine Happy Hour mehr', productId: 'beer', at: '2026-07-15T17:00:00Z', expected: [450, 'base'] },
  { name: 'unbekannter Artikel ist nicht verkäuflich', productId: 'unknown', at: '2026-12-16T11:00:00Z', expected: null },
];

describe('[TST-042] [CAT-009] [CAT-010] [CAT-003] Preisermittlung', () => {
  it.each(PRICE_CASES)('$name', (c) => {
    const result = resolvePrice(LISTS, {
      productId: c.productId,
      variantId: c.variantId ?? null,
      areaId: c.areaId ?? null,
      saleContext: c.ctx ?? 'DINE_IN',
      at: new Date(c.at),
      timeZone: TZ,
    });
    expect(result === null ? null : [result.priceCents, result.priceListId]).toEqual(c.expected);
  });

  it('lehnt negative oder gebrochene Preise in der Konfiguration ab', () => {
    const bad: PriceListDef[] = [{ id: 'x', saleContext: 'ANY', priority: 0, prices: [{ productId: 'p', priceCents: 1.5 }] }];
    expect(() => resolvePrice(bad, { productId: 'p', saleContext: 'DINE_IN', at: new Date('2026-12-16T11:00:00Z'), timeZone: TZ })).toThrow(DomainError);
  });
});

// ---------------------------------------------------------------------------------------------
// Steuern
// ---------------------------------------------------------------------------------------------

const TAX_RULES: TaxRateRule[] = [
  { taxClassId: 'food', saleContext: 'ANY', rateBp: 300, validFrom: '2024-01-01', validTo: '2026-12-31' },
  { taxClassId: 'food', saleContext: 'ANY', rateBp: 800, validFrom: '2027-01-01' },
  { taxClassId: 'alcohol', saleContext: 'ANY', rateBp: 1700, validFrom: '2024-01-01' },
  { taxClassId: 'beverage', saleContext: 'ANY', rateBp: 1700, validFrom: '2024-01-01' },
  { taxClassId: 'beverage', saleContext: 'TAKEAWAY', rateBp: 800, validFrom: '2024-01-01' },
];

describe('[TST-042] [TAX-001] [TAX-002] [CAT-008] Steuersatz aus Klasse, Verkaufsart und Datum', () => {
  it.each([
    ['food', 'DINE_IN', '2026-12-31', 300],
    ['food', 'DINE_IN', '2027-01-01', 800],
    ['food', 'TAKEAWAY', '2026-06-01', 300],
    ['alcohol', 'TAKEAWAY', '2026-06-01', 1700],
    ['beverage', 'DINE_IN', '2026-06-01', 1700],
    ['beverage', 'TAKEAWAY', '2026-06-01', 800],
  ] as const)('%s / %s / %s → %i bp', (taxClassId, saleContext, serviceDate, expected) => {
    expect(resolveTaxRate(TAX_RULES, { taxClassId, saleContext, serviceDate })).toBe(expected);
  });

  it('fehlender Satz bricht ab statt zu raten', () => {
    expect(() => resolveTaxRate(TAX_RULES, { taxClassId: 'unknown', saleContext: 'DINE_IN', serviceDate: '2026-06-01' })).toThrow(
      expect.objectContaining({ code: 'TAX_RATE_MISSING' }),
    );
    expect(() => resolveTaxRate(TAX_RULES, { taxClassId: 'food', saleContext: 'DINE_IN', serviceDate: '2023-12-31' })).toThrow(
      expect.objectContaining({ code: 'TAX_RATE_MISSING' }),
    );
  });

  it('überlappende Sätze werden erkannt und nicht verwendet', () => {
    const rules = [...TAX_RULES, { taxClassId: 'alcohol', saleContext: 'ANY' as const, rateBp: 1600, validFrom: '2026-01-01', validTo: '2026-12-31' }];
    expect(() => resolveTaxRate(rules, { taxClassId: 'alcohol', saleContext: 'DINE_IN', serviceDate: '2026-06-01' })).toThrow(
      expect.objectContaining({ code: 'TAX_RATE_AMBIGUOUS' }),
    );
    expect(findOverlappingTaxRules(rules)).toEqual([[2, 5]]);
    expect(findOverlappingTaxRules(TAX_RULES)).toEqual([]);
  });

  it('ungültige Sätze werden abgelehnt', () => {
    const bad = [{ taxClassId: 'x', saleContext: 'ANY' as const, rateBp: 10_001, validFrom: '2024-01-01' }];
    expect(() => resolveTaxRate(bad, { taxClassId: 'x', saleContext: 'DINE_IN', serviceDate: '2026-01-01' })).toThrow(DomainError);
    const reversed = [{ taxClassId: 'x', saleContext: 'ANY' as const, rateBp: 300, validFrom: '2026-02-01', validTo: '2026-01-01' }];
    expect(() => findOverlappingTaxRules(reversed)).toThrow(DomainError);
  });
});

describe('[TST-042] [TAX-003] Brutto → Netto + Steuer', () => {
  it.each([
    [1250, 1700, 1068, 182],
    [1000, 300, 971, 29],
    [100, 800, 93, 7],
    [1, 1700, 1, 0],
    [0, 1700, 0, 0],
    [999, 1400, 876, 123],
    [450, 300, 437, 13],
    [12345, 1700, 10551, 1794],
    [-1250, 1700, -1068, -182],
    [2000, 0, 2000, 0],
    [117, 1700, 100, 17],
    [103, 300, 100, 3],
  ])('%i Cent bei %i bp → netto %i, Steuer %i', (gross, rate, net, tax) => {
    expect(splitGross(gross, rate)).toEqual({ grossCents: gross, netCents: net, taxCents: tax });
  });

  it('Rundung je Satz und je Position unterscheiden sich nachvollziehbar', () => {
    const lines = [250, 250, 250].map((grossCents) => ({ grossCents, rateBp: 1700 }));
    expect(summarizeTaxes(lines, 'PER_RATE')).toEqual([{ rateBp: 1700, grossCents: 750, netCents: 641, taxCents: 109 }]);
    expect(summarizeTaxes(lines, 'PER_LINE')).toEqual([{ rateBp: 1700, grossCents: 750, netCents: 642, taxCents: 108 }]);
  });

  it('Steuerzusammenfassung nach Sätzen sortiert', () => {
    const rows = summarizeTaxes([
      { grossCents: 1250, rateBp: 1700 },
      { grossCents: 1000, rateBp: 300 },
      { grossCents: 117, rateBp: 1700 },
    ]);
    expect(rows).toEqual([
      { rateBp: 300, grossCents: 1000, netCents: 971, taxCents: 29 },
      { rateBp: 1700, grossCents: 1367, netCents: 1168, taxCents: 199 },
    ]);
  });

  it('lehnt ungültige Eingaben ab', () => {
    expect(() => splitGross(1.5, 300)).toThrow(DomainError);
    expect(() => splitGross(100, -1)).toThrow(DomainError);
  });
});

// ---------------------------------------------------------------------------------------------
// Modifier
// ---------------------------------------------------------------------------------------------

const GROUPS: ModifierGroupDef[] = [
  {
    id: 'cooking',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: 'rare', priceDeltaCents: 0 },
      { id: 'medium', priceDeltaCents: 0 },
      { id: 'well', priceDeltaCents: 0 },
    ],
  },
  {
    id: 'side',
    minSelect: 0,
    maxSelect: 2,
    options: [
      { id: 'fries', priceDeltaCents: 0 },
      { id: 'salad', priceDeltaCents: 0 },
      { id: 'sauce', priceDeltaCents: 150, maxQuantity: 2 },
      { id: 'no-side', priceDeltaCents: -200 },
    ],
  },
  {
    id: 'topping',
    minSelect: 0,
    maxSelect: 3,
    options: [
      { id: 'bacon', priceDeltaCents: 200 },
      { id: 'cheese', priceDeltaCents: 100 },
    ],
  },
];

const m = (groupId: string, optionId: string, quantity?: number): ModifierSelection => ({ groupId, optionId, quantity });

describe('[TST-042] [CAT-004] [POS-012] Modifier-Prüfung', () => {
  it.each<[string, ModifierSelection[], string[], number | null]>([
    ['Pflichtgruppe fehlt', [], ['BELOW_MIN:cooking'], null],
    ['Pflichtauswahl erfüllt', [m('cooking', 'medium')], [], 0],
    ['zwei Garstufen', [m('cooking', 'rare'), m('cooking', 'medium')], ['ABOVE_MAX:cooking'], null],
    ['Sauce doppelt erlaubt', [m('cooking', 'medium'), m('side', 'sauce', 2)], [], 300],
    ['Sauce dreifach', [m('cooking', 'medium'), m('side', 'sauce', 3)], ['OPTION_QUANTITY_EXCEEDED:side', 'ABOVE_MAX:side'], null],
    ['drei Beilagen', [m('cooking', 'medium'), m('side', 'fries'), m('side', 'salad'), m('side', 'sauce')], ['ABOVE_MAX:side'], null],
    ['unbekannte Gruppe', [m('cooking', 'medium'), m('dessert', 'x')], ['UNKNOWN_GROUP:dessert'], null],
    ['unbekannte Option', [m('cooking', 'blue')], ['UNKNOWN_OPTION:cooking', 'BELOW_MIN:cooking'], null],
    ['Menge 0', [m('cooking', 'medium', 0)], ['INVALID_QUANTITY:cooking', 'BELOW_MIN:cooking'], null],
    ['Mehrfachauswahl mit Aufpreisen', [m('cooking', 'well'), m('topping', 'bacon'), m('topping', 'cheese')], [], 300],
    ['gleiche Option zweimal einzeln', [m('cooking', 'well'), m('side', 'sauce'), m('side', 'sauce')], [], 300],
    ['Beilage abbestellt (negativer Aufpreis)', [m('cooking', 'medium'), m('side', 'no-side')], [], -200],
  ])('%s', (_name, selections, expectedIssues, expectedDelta) => {
    const issues = validateModifierSelection(GROUPS, selections).map((i) => `${i.code}:${i.groupId}`);
    expect(issues).toEqual(expectedIssues);
    if (expectedDelta !== null) expect(modifierDeltaCents(GROUPS, selections)).toBe(expectedDelta);
  });

  it.each<[string, ModifierGroupDef]>([
    ['Minimum über Maximum', { id: 'g', minSelect: 2, maxSelect: 1, options: [{ id: 'a', priceDeltaCents: 0 }, { id: 'b', priceDeltaCents: 0 }] }],
    ['Maximum 0', { id: 'g', minSelect: 0, maxSelect: 0, options: [{ id: 'a', priceDeltaCents: 0 }] }],
    ['doppelte Option', { id: 'g', minSelect: 0, maxSelect: 1, options: [{ id: 'a', priceDeltaCents: 0 }, { id: 'a', priceDeltaCents: 0 }] }],
    ['Minimum nicht erfüllbar', { id: 'g', minSelect: 2, maxSelect: 2, options: [{ id: 'a', priceDeltaCents: 0 }] }],
    ['gebrochener Aufpreis', { id: 'g', minSelect: 0, maxSelect: 1, options: [{ id: 'a', priceDeltaCents: 0.5 }] }],
    ['ungültige Höchstmenge', { id: 'g', minSelect: 0, maxSelect: 1, options: [{ id: 'a', priceDeltaCents: 0, maxQuantity: 0 }] }],
  ])('ungültige Gruppenkonfiguration: %s', (_name, group) => {
    expect(() => assertModifierGroup(group)).toThrow(DomainError);
  });

  it('gültige Gruppen werden akzeptiert', () => {
    for (const g of GROUPS) expect(() => assertModifierGroup(g)).not.toThrow();
  });

  it('Aufpreis einer unbekannten Option ist ein Fehler', () => {
    expect(() => modifierDeltaCents(GROUPS, [m('cooking', 'blue')])).toThrow(DomainError);
  });
});

// ---------------------------------------------------------------------------------------------
// Rabatte und Positionen
// ---------------------------------------------------------------------------------------------

describe('[TST-042] [POS-015] Rabatte', () => {
  it.each<[number, Discount, number]>([
    [1999, { kind: 'PERCENT', bp: 1000 }, 200],
    [1250, { kind: 'PERCENT', bp: 1500 }, 188],
    [333, { kind: 'PERCENT', bp: 3333 }, 111],
    [1000, ON_THE_HOUSE, 1000],
    [300, { kind: 'AMOUNT', cents: 500 }, 300],
    [0, { kind: 'PERCENT', bp: 5000 }, 0],
    [5, { kind: 'PERCENT', bp: 5000 }, 3],
  ])('%i Cent mit %o → %i Cent Rabatt', (gross, discount, expected) => {
    expect(discountAmount(gross, discount)).toBe(expected);
  });

  it.each<[string, number, Discount, number | undefined, boolean]>([
    ['10 % bei Grenze 10 %', 1000, { kind: 'PERCENT', bp: 1000 }, 1000, true],
    ['10,01 % bei Grenze 10 %', 1000, { kind: 'PERCENT', bp: 1001 }, 1000, false],
    ['1,00 € von 10 € bei Grenze 10 %', 1000, { kind: 'AMOUNT', cents: 100 }, 1000, true],
    ['1,01 € von 10 € bei Grenze 10 %', 1000, { kind: 'AMOUNT', cents: 101 }, 1000, false],
    ['1 Cent von 3 Cent wird aufgerundet gemessen', 3, { kind: 'AMOUNT', cents: 1 }, 3333, false],
    ['offert ohne Grenze', 1000, ON_THE_HOUSE, undefined, true],
    ['offert mit Grenze 50 %', 1000, ON_THE_HOUSE, 5000, false],
  ])('[PERM-004] %s', (_name, gross, discount, limit, allowed) => {
    expect(isDiscountWithinLimit(gross, discount, limit)).toBe(allowed);
  });

  it('ungültige Rabatte werden abgelehnt', () => {
    expect(() => discountAmount(100, { kind: 'PERCENT', bp: 10_001 })).toThrow(DomainError);
    expect(() => discountAmount(100, { kind: 'AMOUNT', cents: -1 })).toThrow(DomainError);
    expect(() => isDiscountWithinLimit(100, { kind: 'PERCENT', bp: -5 }, 1000)).toThrow(DomainError);
  });

  it('Rabattanteil in Basispunkten', () => {
    expect(discountEquivalentBp(1000, 250)).toBe(2500);
    expect(discountEquivalentBp(0, 0)).toBe(0);
    expect(discountEquivalentBp(0, 10)).toBe(10_000);
  });

  it('Bestellrabatt wird exakt auf Positionen verteilt', () => {
    expect(allocateOrderDiscount([1000, 2000, 3001], { kind: 'PERCENT', bp: 1000 })).toEqual([100, 200, 300]);
    expect(allocateOrderDiscount([500, 500], { kind: 'AMOUNT', cents: 1 })).toEqual([1, 0]);
  });
});

describe('[TST-042] [POS-004] [POS-007] Positionsbetrag', () => {
  it('Einheitspreis + Modifier × Menge − Rabatt', () => {
    expect(computeLine({ unitPriceCents: 1650, quantity: 2, modifierDeltaCents: 300, discount: { kind: 'PERCENT', bp: 1000 } })).toEqual({
      unitPriceCents: 1950,
      quantity: 2,
      grossBeforeDiscountCents: 3900,
      discountCents: 390,
      grossCents: 3510,
    });
  });

  it('offener Artikel zu 0 € ist zulässig', () => {
    expect(computeLine({ unitPriceCents: 0, quantity: 1 }).grossCents).toBe(0);
  });

  it.each([
    ['Menge 0', { unitPriceCents: 100, quantity: 0 }],
    ['gebrochene Menge', { unitPriceCents: 100, quantity: 1.5 }],
    ['negativer Preis', { unitPriceCents: -1, quantity: 1 }],
    ['Modifier macht Preis negativ', { unitPriceCents: 150, quantity: 1, modifierDeltaCents: -200 }],
    ['gebrochener Aufpreis', { unitPriceCents: 150, quantity: 1, modifierDeltaCents: 0.5 }],
    ['Betrag außerhalb des Bereichs', { unitPriceCents: Number.MAX_SAFE_INTEGER, quantity: 2 }],
  ])('lehnt ab: %s', (_name, input) => {
    expect(() => computeLine(input)).toThrow(DomainError);
  });
});

// ---------------------------------------------------------------------------------------------
// Menüs
// ---------------------------------------------------------------------------------------------

const SLOTS: MenuSlotDef[] = [
  { id: 'starter', minSelect: 1, maxSelect: 1, options: [{ productId: 'soup' }, { productId: 'salad' }] },
  { id: 'main', minSelect: 1, maxSelect: 1, options: [{ productId: 'steak', surchargeCents: 800 }, { productId: 'fish' }] },
  { id: 'drink', minSelect: 0, maxSelect: 1, options: [{ productId: 'wine' }, { productId: 'water' }] },
];

const soup: MenuComponentSelection = { slotId: 'starter', productId: 'soup', referencePriceCents: 900, taxClassId: 'food' };
const steak: MenuComponentSelection = { slotId: 'main', productId: 'steak', referencePriceCents: 2200, taxClassId: 'food' };
const fish: MenuComponentSelection = { slotId: 'main', productId: 'fish', referencePriceCents: 2000, taxClassId: 'food' };
const wine: MenuComponentSelection = { slotId: 'drink', productId: 'wine', referencePriceCents: 700, taxClassId: 'alcohol' };

describe('[TST-042] [CAT-006] [POS-013] [TAX-005] Menüs', () => {
  it('Festpreis plus Aufpreis', () => {
    expect(computeMenuPrice({ kind: 'FIXED', priceCents: 3500 }, SLOTS, [soup, steak, wine])).toBe(4300);
  });

  it('Summe der Bestandteile mit Menürabatt', () => {
    expect(computeMenuPrice({ kind: 'SUM_OF_COMPONENTS', adjustmentCents: -300 }, SLOTS, [soup, fish])).toBe(2600);
  });

  it('Modifier eines Bestandteils erhöhen den Menüpreis', () => {
    expect(computeMenuPrice({ kind: 'FIXED', priceCents: 3500 }, SLOTS, [soup, { ...fish, modifierDeltaCents: 150 }])).toBe(3650);
  });

  it.each<[string, MenuComponentSelection[], string[]]>([
    ['Hauptgang fehlt', [soup], ['BELOW_MIN:main']],
    ['zwei Vorspeisen', [soup, { ...soup, productId: 'salad' }, fish], ['ABOVE_MAX:starter']],
    ['Artikel nicht im Slot', [soup, { ...fish, productId: 'burger' }], ['PRODUCT_NOT_ALLOWED:main', 'BELOW_MIN:main']],
    ['unbekannter Slot', [soup, fish, { ...wine, slotId: 'dessert' }], ['UNKNOWN_SLOT:dessert']],
    ['gültig ohne optionales Getränk', [soup, fish], []],
  ])('Auswahlprüfung: %s', (_name, selections, expected) => {
    expect(validateMenuSelection(SLOTS, selections).map((i) => `${i.code}:${i.slotId}`)).toEqual(expected);
  });

  it('ungültige Auswahl ergibt keinen Preis', () => {
    expect(() => computeMenuPrice({ kind: 'FIXED', priceCents: 3500 }, SLOTS, [soup])).toThrow(expect.objectContaining({ code: 'MENU_INVALID' }));
  });

  it('negativer Menüpreis wird abgelehnt', () => {
    expect(() => computeMenuPrice({ kind: 'SUM_OF_COMPONENTS', adjustmentCents: -5000 }, SLOTS, [soup, fish])).toThrow(DomainError);
  });

  it('Steueraufteilung anteilig nach Einzelpreisen (DEC-054)', () => {
    expect(splitMenuForTax(3500, [soup, steak, wine], 'PROPORTIONAL_REFERENCE_PRICE', 'menu')).toEqual([
      { taxClassId: 'food', grossCents: 2855 },
      { taxClassId: 'alcohol', grossCents: 645 },
    ]);
    expect(splitMenuForTax(4300, [soup, steak, wine], 'PROPORTIONAL_REFERENCE_PRICE', 'menu')).toEqual([
      { taxClassId: 'food', grossCents: 3508 },
      { taxClassId: 'alcohol', grossCents: 792 },
    ]);
  });

  it('Steueraufteilung alternativ zur Klasse des Menüartikels', () => {
    expect(splitMenuForTax(3500, [soup, steak, wine], 'MENU_TAX_CLASS', 'menu')).toEqual([{ taxClassId: 'menu', grossCents: 3500 }]);
  });

  it('ohne Einzelpreise fällt die Aufteilung auf die Menüklasse zurück', () => {
    expect(splitMenuForTax(3500, [{ ...soup, referencePriceCents: 0 }], 'PROPORTIONAL_REFERENCE_PRICE', 'menu')).toEqual([
      { taxClassId: 'menu', grossCents: 3500 },
    ]);
    expect(() => splitMenuForTax(1.5, [soup], 'MENU_TAX_CLASS', 'menu')).toThrow(DomainError);
  });
});

// ---------------------------------------------------------------------------------------------
// Verfügbarkeit, Zeitfenster, Rundung
// ---------------------------------------------------------------------------------------------

describe('[TST-042] [CAT-011] [CAT-012] Verfügbarkeit', () => {
  const lunch = { windows: [{ days: [1, 2, 3, 4, 5], from: '11:30', to: '14:30' }] };
  it.each([
    ['Mittagsartikel Mittwoch 12:00', lunch, '2026-12-16T11:00:00Z', { available: true }],
    ['Mittagsartikel Mittwoch 15:00', lunch, '2026-12-16T14:00:00Z', { available: false, reason: 'OUT_OF_HOURS' }],
    ['Mittagsartikel Samstag 12:00', lunch, '2026-12-19T11:00:00Z', { available: false, reason: 'OUT_OF_HOURS' }],
    ['ausverkauft', { soldOut: true }, '2026-12-16T11:00:00Z', { available: false, reason: 'SOLD_OUT' }],
    ['inaktiv', { active: false, soldOut: true }, '2026-12-16T11:00:00Z', { available: false, reason: 'INACTIVE' }],
    ['außerhalb des Zeitraums', { validFrom: '2027-01-01' }, '2026-12-16T11:00:00Z', { available: false, reason: 'OUT_OF_PERIOD' }],
    ['ohne Einschränkung', {}, '2026-12-16T11:00:00Z', { available: true }],
  ])('%s', (_name, def, at, expected) => {
    expect(checkAvailability(def, new Date(at), TZ)).toEqual(expected);
  });
});

describe('[CAT-010] Zeitfenster', () => {
  it('Ortszeit und Wochentag über die Zeitumstellung', () => {
    // 29.03.2026: Umstellung auf Sommerzeit um 02:00 → 03:00 Ortszeit
    expect(localMoment(new Date('2026-03-29T00:30:00Z'), TZ)).toEqual({ weekday: 7, minuteOfDay: 90, date: '2026-03-29' });
    expect(localMoment(new Date('2026-03-29T01:30:00Z'), TZ)).toEqual({ weekday: 7, minuteOfDay: 210, date: '2026-03-29' });
  });

  it('Fenster über Mitternacht gehört zum Starttag', () => {
    const w = { days: [6], from: '22:00', to: '03:00' };
    expect(isInWindow(w, { weekday: 6, minuteOfDay: 23 * 60, date: '' })).toBe(true);
    expect(isInWindow(w, { weekday: 7, minuteOfDay: 60, date: '' })).toBe(true);
    expect(isInWindow(w, { weekday: 7, minuteOfDay: 23 * 60, date: '' })).toBe(false);
    expect(isInWindow(w, { weekday: 7, minuteOfDay: 4 * 60, date: '' })).toBe(false);
  });

  it.each([
    [{ days: [], from: '10:00', to: '11:00' }],
    [{ days: [8], from: '10:00', to: '11:00' }],
    [{ days: [1], from: '24:00', to: '11:00' }],
    [{ days: [1], from: '10:00', to: '10:00' }],
  ])('ungültiges Fenster %o', (w) => {
    expect(() => validateTimeWindow(w)).toThrow(RangeError);
  });

  it('gültiges Fenster und Zeitangaben', () => {
    expect(() => validateTimeWindow({ days: [1, 7], from: '23:00', to: '01:00' })).not.toThrow();
    expect(parseHhMm('07:05')).toBe(425);
    expect(() => localMoment(new Date('invalid'), TZ)).toThrow(RangeError);
    expect(() => checkAvailability({ validFrom: '2026-1-1' }, new Date('2026-12-16T11:00:00Z'), TZ)).toThrow(RangeError);
  });
});

describe('[DB-004] Ganzzahlige Rundung und Verteilung', () => {
  it.each([
    [5n, 2n, 3n],
    [-5n, 2n, -3n],
    [4n, 3n, 1n],
    [5n, -2n, -3n],
    [1n, 3n, 0n],
  ])('%s / %s → %s (halb von null weg)', (n, d, q) => {
    expect(divRoundHalfAwayFromZero(n, d)).toBe(q);
  });

  it('Fehlerfälle', () => {
    expect(() => divRoundHalfAwayFromZero(1n, 0n)).toThrow(RangeError);
    expect(() => mulDivRound(1.5, 1, 1)).toThrow(TypeError);
    expect(() => mulDivRound(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
    expect(() => allocateProportionally(1.5, [1])).toThrow(TypeError);
    expect(() => allocateProportionally(1, [])).toThrow(RangeError);
    expect(() => allocateProportionally(1, [-1])).toThrow(RangeError);
  });

  it.each([
    [3500, [900, 2200, 700], [829, 2026, 645]],
    [-10, [1, 1, 1], [-4, -3, -3]],
    [10, [0, 0], [5, 5]],
    [0, [], []],
    [7, [1, 0, 1], [4, 0, 3]],
  ])('%i nach %o → %o', (total, weights, expected) => {
    const result = allocateProportionally(total, weights);
    expect(result).toEqual(expected);
    expect(result.reduce((a, b) => a + b, 0)).toBe(total);
  });
});
