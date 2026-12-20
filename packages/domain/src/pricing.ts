import { allocateProportionally, mulDivRound } from './rounding.js';
import { isInDateRange, isInSchedule, localMoment, type TimeWindow } from './schedule.js';
import { DomainError, type SaleContext, type SaleContextRule } from './tax.js';

/**
 * Preisermittlung (CAT-003…006, CAT-009…011, POS-012, POS-013, POS-015). Reine Funktionen, die auf
 * Tablet, Bridge und Cloud identisch rechnen (ARC-009). Alle Beträge sind Brutto-Cent (TAX-003).
 */

// ---------------------------------------------------------------------------------------------
// Preislisten
// ---------------------------------------------------------------------------------------------

export interface PriceEntry {
  productId: string;
  /** leer = Preis für den Artikel ohne Variante bzw. für Varianten ohne eigenen Preis */
  variantId?: string | null;
  priceCents: number;
}

export interface PriceListDef {
  id: string;
  /** Verkaufsbereiche, in denen die Liste gilt; leer/fehlend = alle Bereiche (CAT-009) */
  areaIds?: readonly string[] | null;
  saleContext: SaleContextRule;
  /** Zeitfenster, z. B. Happy Hour (CAT-010); leer/fehlend = immer */
  windows?: readonly TimeWindow[] | null;
  validFrom?: string | null;
  validTo?: string | null;
  /** höhere Priorität gewinnt */
  priority: number;
  prices: readonly PriceEntry[];
}

export interface PriceQuery {
  productId: string;
  variantId?: string | null;
  areaId?: string | null;
  saleContext: SaleContext;
  /** Zeitpunkt der Positionserfassung (CAT-010) */
  at: Date;
  timeZone: string;
}

export interface ResolvedPrice {
  priceCents: number;
  priceListId: string;
}

function specificity(list: PriceListDef): number {
  return (list.areaIds && list.areaIds.length > 0 ? 2 : 0) + (list.saleContext !== 'ANY' ? 1 : 0);
}

/** Liefert die Preislisten, die zum Zeitpunkt, im Bereich und für die Verkaufsart gelten, in Vorrangreihenfolge. */
export function applicablePriceLists(lists: readonly PriceListDef[], query: Omit<PriceQuery, 'productId' | 'variantId'>): PriceListDef[] {
  const moment = localMoment(query.at, query.timeZone);
  return lists
    .filter((l) => {
      if (l.saleContext !== 'ANY' && l.saleContext !== query.saleContext) return false;
      if (l.areaIds && l.areaIds.length > 0 && (!query.areaId || !l.areaIds.includes(query.areaId))) return false;
      if (!isInDateRange({ validFrom: l.validFrom ?? null, validTo: l.validTo ?? null }, moment.date)) return false;
      return isInSchedule(l.windows, moment);
    })
    .sort((a, b) => b.priority - a.priority || specificity(b) - specificity(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Ermittelt den Preis eines Artikels. Die Listen werden in Vorrangreihenfolge durchsucht; eine Liste
 * ohne Eintrag für den Artikel wird übersprungen (z. B. Happy-Hour-Liste nur für Getränke).
 * Bei einer Variante (CAT-003) zählt zuerst ein Preis genau für diese Variante in irgendeiner gültigen
 * Liste; nur wenn es keinen gibt, gilt der Artikelpreis ohne Variante. So erbt eine Variante nie
 * versehentlich den Grundpreis einer höher priorisierten Liste.
 * `null` bedeutet: zu diesem Zeitpunkt nicht verkäuflich (kein Preis konfiguriert).
 */
export function resolvePrice(lists: readonly PriceListDef[], query: PriceQuery): ResolvedPrice | null {
  const ordered = applicablePriceLists(lists, query);
  const find = (variantId: string | null): ResolvedPrice | null => {
    for (const list of ordered) {
      const entry = list.prices.find((p) => p.productId === query.productId && (p.variantId ?? null) === variantId);
      if (entry) {
        assertPrice(entry.priceCents);
        return { priceCents: entry.priceCents, priceListId: list.id };
      }
    }
    return null;
  };
  return (query.variantId ? find(query.variantId) : null) ?? find(null);
}

function assertPrice(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new DomainError('PRICE_INVALID', `invalid price: ${value}`);
}

// ---------------------------------------------------------------------------------------------
// Verfügbarkeit
// ---------------------------------------------------------------------------------------------

export interface AvailabilityDef {
  active?: boolean;
  soldOut?: boolean;
  windows?: readonly TimeWindow[] | null;
  validFrom?: string | null;
  validTo?: string | null;
}

export type UnavailableReason = 'INACTIVE' | 'SOLD_OUT' | 'OUT_OF_PERIOD' | 'OUT_OF_HOURS';

export interface AvailabilityResult {
  available: boolean;
  reason?: UnavailableReason;
}

/** Zeitabhängige Verfügbarkeit (CAT-011) und „ausverkauft“ (CAT-012). */
export function checkAvailability(def: AvailabilityDef, at: Date, timeZone: string): AvailabilityResult {
  if (def.active === false) return { available: false, reason: 'INACTIVE' };
  if (def.soldOut === true) return { available: false, reason: 'SOLD_OUT' };
  const moment = localMoment(at, timeZone);
  if (!isInDateRange({ validFrom: def.validFrom ?? null, validTo: def.validTo ?? null }, moment.date)) {
    return { available: false, reason: 'OUT_OF_PERIOD' };
  }
  if (!isInSchedule(def.windows, moment)) return { available: false, reason: 'OUT_OF_HOURS' };
  return { available: true };
}

// ---------------------------------------------------------------------------------------------
// Modifier
// ---------------------------------------------------------------------------------------------

export interface ModifierOptionDef {
  id: string;
  priceDeltaCents: number;
  /** wie oft dieselbe Option gewählt werden darf (Standard 1) */
  maxQuantity?: number;
}

export interface ModifierGroupDef {
  id: string;
  /** 0 = optional; ≥ 1 = Pflichtauswahl (CAT-004) */
  minSelect: number;
  maxSelect: number;
  options: readonly ModifierOptionDef[];
}

export interface ModifierSelection {
  groupId: string;
  optionId: string;
  quantity?: number;
}

export type ModifierIssueCode =
  | 'UNKNOWN_GROUP'
  | 'UNKNOWN_OPTION'
  | 'INVALID_QUANTITY'
  | 'OPTION_QUANTITY_EXCEEDED'
  | 'BELOW_MIN'
  | 'ABOVE_MAX';

export interface ModifierIssue {
  code: ModifierIssueCode;
  groupId: string;
  optionId?: string;
}

/** Prüft eine Modifiergruppe auf gültige Konfiguration (vor dem Speichern im Backoffice). */
export function assertModifierGroup(group: ModifierGroupDef): void {
  const { minSelect, maxSelect } = group;
  if (!Number.isInteger(minSelect) || !Number.isInteger(maxSelect) || minSelect < 0 || maxSelect < 1 || minSelect > maxSelect) {
    throw new DomainError('MODIFIER_GROUP_INVALID', `invalid min/max for modifier group ${group.id}`);
  }
  const ids = new Set<string>();
  let capacity = 0;
  for (const o of group.options) {
    if (ids.has(o.id)) throw new DomainError('MODIFIER_GROUP_INVALID', `duplicate option ${o.id}`);
    ids.add(o.id);
    if (!Number.isSafeInteger(o.priceDeltaCents)) throw new DomainError('MODIFIER_GROUP_INVALID', `invalid price delta for ${o.id}`);
    const maxQ = o.maxQuantity ?? 1;
    if (!Number.isInteger(maxQ) || maxQ < 1) throw new DomainError('MODIFIER_GROUP_INVALID', `invalid max quantity for ${o.id}`);
    capacity += maxQ;
  }
  if (capacity < minSelect) {
    throw new DomainError('MODIFIER_GROUP_INVALID', `modifier group ${group.id} cannot satisfy its minimum`);
  }
}

/**
 * Prüft die Modifier-Auswahl einer Position (POS-012): bekannte Gruppen/Optionen, Mengen,
 * Mindest- und Höchstauswahl je Gruppe. Liefert alle Verstöße, leeres Ergebnis = gültig.
 */
export function validateModifierSelection(
  groups: readonly ModifierGroupDef[],
  selections: readonly ModifierSelection[],
): ModifierIssue[] {
  const issues: ModifierIssue[] = [];
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const counts = new Map<string, Map<string, number>>();
  for (const s of selections) {
    const group = byGroup.get(s.groupId);
    if (!group) {
      issues.push({ code: 'UNKNOWN_GROUP', groupId: s.groupId });
      continue;
    }
    if (!group.options.some((o) => o.id === s.optionId)) {
      issues.push({ code: 'UNKNOWN_OPTION', groupId: s.groupId, optionId: s.optionId });
      continue;
    }
    const q = s.quantity ?? 1;
    if (!Number.isInteger(q) || q < 1) {
      issues.push({ code: 'INVALID_QUANTITY', groupId: s.groupId, optionId: s.optionId });
      continue;
    }
    const perOption = counts.get(s.groupId) ?? new Map<string, number>();
    perOption.set(s.optionId, (perOption.get(s.optionId) ?? 0) + q);
    counts.set(s.groupId, perOption);
  }
  for (const group of groups) {
    const perOption = counts.get(group.id) ?? new Map<string, number>();
    let total = 0;
    for (const [optionId, q] of perOption) {
      const option = group.options.find((o) => o.id === optionId)!;
      if (q > (option.maxQuantity ?? 1)) issues.push({ code: 'OPTION_QUANTITY_EXCEEDED', groupId: group.id, optionId });
      total += q;
    }
    if (total < group.minSelect) issues.push({ code: 'BELOW_MIN', groupId: group.id });
    if (total > group.maxSelect) issues.push({ code: 'ABOVE_MAX', groupId: group.id });
  }
  return issues;
}

/** Summe der Aufpreise einer (gültigen) Modifier-Auswahl je Einheit. */
export function modifierDeltaCents(groups: readonly ModifierGroupDef[], selections: readonly ModifierSelection[]): number {
  let sum = 0;
  for (const s of selections) {
    const option = groups.find((g) => g.id === s.groupId)?.options.find((o) => o.id === s.optionId);
    if (!option) throw new DomainError('MODIFIER_GROUP_INVALID', `unknown modifier option ${s.groupId}/${s.optionId}`);
    sum += option.priceDeltaCents * (s.quantity ?? 1);
  }
  return sum;
}

// ---------------------------------------------------------------------------------------------
// Rabatte (POS-015)
// ---------------------------------------------------------------------------------------------

export type Discount = { kind: 'PERCENT'; bp: number } | { kind: 'AMOUNT'; cents: number };

/** „Offert“ = 100 % Rabatt. */
export const ON_THE_HOUSE: Discount = { kind: 'PERCENT', bp: 10_000 };

function assertDiscount(d: Discount): void {
  if (d.kind === 'PERCENT') {
    if (!Number.isInteger(d.bp) || d.bp < 0 || d.bp > 10_000) throw new DomainError('DISCOUNT_INVALID', `invalid percent discount: ${d.bp}`);
  } else if (!Number.isSafeInteger(d.cents) || d.cents < 0) {
    throw new DomainError('DISCOUNT_INVALID', `invalid amount discount: ${d.cents}`);
  }
}

/** Rabattbetrag in Cent für einen Bruttobetrag; nie höher als der Betrag selbst. */
export function discountAmount(grossCents: number, discount: Discount): number {
  assertDiscount(discount);
  if (grossCents <= 0) return 0;
  const raw = discount.kind === 'PERCENT' ? mulDivRound(grossCents, discount.bp, 10_000) : discount.cents;
  return Math.min(raw, grossCents);
}

/** Rabatt als Basispunkte des Betrags, aufgerundet (für die Prüfung gegen `maxDiscountBp`). */
export function discountEquivalentBp(grossCents: number, discountCents: number): number {
  if (grossCents <= 0) return discountCents > 0 ? 10_000 : 0;
  return Math.min(10_000, Math.ceil((discountCents * 10_000) / grossCents));
}

/**
 * Prüft einen Rabatt gegen die Grenze der Rolle (Permission-Constraint `maxDiscountBp`, PERM-004).
 * Ohne Grenze ist jeder gültige Rabatt erlaubt. Prozentrabatte werden am Prozentsatz gemessen,
 * Betragsrabatte an ihrem Anteil am Betrag.
 */
export function isDiscountWithinLimit(grossCents: number, discount: Discount, maxDiscountBp?: number): boolean {
  assertDiscount(discount);
  if (maxDiscountBp === undefined) return true;
  const bp = discount.kind === 'PERCENT' ? discount.bp : discountEquivalentBp(grossCents, discountAmount(grossCents, discount));
  return bp <= maxDiscountBp;
}

// ---------------------------------------------------------------------------------------------
// Position
// ---------------------------------------------------------------------------------------------

export interface LineInput {
  /** Grundpreis je Einheit (aus Preisliste oder berechtigtem manuellem Preis) */
  unitPriceCents: number;
  quantity: number;
  /** Summe der Modifier-Aufpreise je Einheit */
  modifierDeltaCents?: number;
  discount?: Discount | null;
}

export interface LineAmounts {
  /** Einzelpreis inkl. Modifier */
  unitPriceCents: number;
  quantity: number;
  grossBeforeDiscountCents: number;
  discountCents: number;
  grossCents: number;
}

export function computeLine(input: LineInput): LineAmounts {
  assertPrice(input.unitPriceCents);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new DomainError('QUANTITY_INVALID', `quantity must be a positive integer: ${input.quantity}`);
  }
  const delta = input.modifierDeltaCents ?? 0;
  if (!Number.isSafeInteger(delta)) throw new DomainError('PRICE_INVALID', `invalid modifier delta: ${delta}`);
  const unit = input.unitPriceCents + delta;
  if (unit < 0) throw new DomainError('PRICE_INVALID', 'unit price including modifiers is negative');
  const before = unit * input.quantity;
  if (!Number.isSafeInteger(before)) throw new DomainError('PRICE_INVALID', 'line amount out of range');
  const discountCents = input.discount ? discountAmount(before, input.discount) : 0;
  return { unitPriceCents: unit, quantity: input.quantity, grossBeforeDiscountCents: before, discountCents, grossCents: before - discountCents };
}

/**
 * Verteilt einen Bestellrabatt auf die Positionen proportional zu ihren Beträgen, damit die
 * Steueraufteilung je Satz korrekt bleibt. Summe der Anteile = Rabattbetrag.
 */
export function allocateOrderDiscount(lineGrossCents: readonly number[], discount: Discount): number[] {
  const total = lineGrossCents.reduce((a, b) => a + b, 0);
  return allocateProportionally(discountAmount(total, discount), lineGrossCents);
}

// ---------------------------------------------------------------------------------------------
// Menüs und Combos (CAT-006, POS-013, TAX-005)
// ---------------------------------------------------------------------------------------------

export interface MenuSlotOptionDef {
  productId: string;
  /** Aufpreis für diese Wahl im Menü (z. B. Rinderfilet +8 €) */
  surchargeCents?: number;
}

export interface MenuSlotDef {
  id: string;
  minSelect: number;
  maxSelect: number;
  options: readonly MenuSlotOptionDef[];
}

export type MenuPriceRule =
  | { kind: 'FIXED'; priceCents: number }
  /** Summe der Einzelpreise der Bestandteile plus Anpassung (negativ = Menürabatt) */
  | { kind: 'SUM_OF_COMPONENTS'; adjustmentCents?: number };

export interface MenuComponentSelection {
  slotId: string;
  productId: string;
  /** Einzelpreis des Bestandteils aus der Preisliste (Grundlage für SUM und Steueraufteilung) */
  referencePriceCents: number;
  taxClassId: string;
  /** Modifier-Aufpreise des Bestandteils */
  modifierDeltaCents?: number;
}

export type MenuIssueCode = 'UNKNOWN_SLOT' | 'PRODUCT_NOT_ALLOWED' | 'BELOW_MIN' | 'ABOVE_MAX';

export interface MenuIssue {
  code: MenuIssueCode;
  slotId: string;
  productId?: string;
}

export function validateMenuSelection(slots: readonly MenuSlotDef[], selections: readonly MenuComponentSelection[]): MenuIssue[] {
  const issues: MenuIssue[] = [];
  const counts = new Map<string, number>();
  for (const s of selections) {
    const slot = slots.find((x) => x.id === s.slotId);
    if (!slot) {
      issues.push({ code: 'UNKNOWN_SLOT', slotId: s.slotId });
      continue;
    }
    if (!slot.options.some((o) => o.productId === s.productId)) {
      issues.push({ code: 'PRODUCT_NOT_ALLOWED', slotId: s.slotId, productId: s.productId });
      continue;
    }
    counts.set(s.slotId, (counts.get(s.slotId) ?? 0) + 1);
  }
  for (const slot of slots) {
    const n = counts.get(slot.id) ?? 0;
    if (n < slot.minSelect) issues.push({ code: 'BELOW_MIN', slotId: slot.id });
    if (n > slot.maxSelect) issues.push({ code: 'ABOVE_MAX', slotId: slot.id });
  }
  return issues;
}

function surchargeOf(slots: readonly MenuSlotDef[], s: MenuComponentSelection): number {
  const option = slots.find((x) => x.id === s.slotId)?.options.find((o) => o.productId === s.productId);
  if (!option) throw new DomainError('MENU_INVALID', `product ${s.productId} not allowed in slot ${s.slotId}`);
  return option.surchargeCents ?? 0;
}

/** Bruttopreis eines Menüs je Einheit: Grundregel + Aufpreise der gewählten Bestandteile + deren Modifier. */
export function computeMenuPrice(rule: MenuPriceRule, slots: readonly MenuSlotDef[], selections: readonly MenuComponentSelection[]): number {
  const issues = validateMenuSelection(slots, selections);
  if (issues.length > 0) throw new DomainError('MENU_INVALID', `invalid menu selection: ${issues.map((i) => i.code).join(',')}`);
  let price: number;
  if (rule.kind === 'FIXED') {
    assertPrice(rule.priceCents);
    price = rule.priceCents;
  } else {
    price = selections.reduce((sum, s) => {
      assertPrice(s.referencePriceCents);
      return sum + s.referencePriceCents;
    }, rule.adjustmentCents ?? 0);
  }
  for (const s of selections) price += surchargeOf(slots, s) + (s.modifierDeltaCents ?? 0);
  if (!Number.isSafeInteger(price) || price < 0) throw new DomainError('MENU_INVALID', `menu price out of range: ${price}`);
  return price;
}

/**
 * Verfahren, mit dem der Menüpreis auf Steuerklassen verteilt wird (TAX-005, Q-LEG-13).
 * `PROPORTIONAL_REFERENCE_PRICE`: anteilig nach Einzelpreisen der Bestandteile (Standard, DEC-054).
 * `MENU_TAX_CLASS`: der ganze Menüpreis zur Steuerklasse des Menüartikels.
 */
export type MenuTaxSplitMethod = 'PROPORTIONAL_REFERENCE_PRICE' | 'MENU_TAX_CLASS';

export interface TaxClassShare {
  taxClassId: string;
  grossCents: number;
}

export function splitMenuForTax(
  menuGrossCents: number,
  components: readonly MenuComponentSelection[],
  method: MenuTaxSplitMethod,
  menuTaxClassId: string,
): TaxClassShare[] {
  if (!Number.isSafeInteger(menuGrossCents)) throw new DomainError('PRICE_INVALID', `integer cents expected: ${menuGrossCents}`);
  const weights = components.map((c) => c.referencePriceCents + (c.modifierDeltaCents ?? 0));
  if (method === 'MENU_TAX_CLASS' || components.length === 0 || weights.every((w) => w <= 0)) {
    return [{ taxClassId: menuTaxClassId, grossCents: menuGrossCents }];
  }
  const shares = allocateProportionally(menuGrossCents, weights.map((w) => Math.max(0, w)));
  const merged = new Map<string, number>();
  components.forEach((c, i) => merged.set(c.taxClassId, (merged.get(c.taxClassId) ?? 0) + shares[i]!));
  return [...merged].map(([taxClassId, grossCents]) => ({ taxClassId, grossCents }));
}
