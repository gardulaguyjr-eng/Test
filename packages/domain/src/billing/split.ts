import { allocateProportionally } from '../rounding.js';
import { splitMenuForTax, type MenuComponentSelection } from '../pricing.js';
import { DomainError } from '../tax.js';
import { activeQuantity, lineDiscountCents, lineGross, orderTotals } from '../order/machine.js';
import type { Order, OrderLine } from '../order/types.js';
import { addFractions, applyFraction, compareFractions, fraction, isOne, isZero, ONE, subFractions, ZERO, type Fraction } from './fraction.js';

/**
 * Teilen von Rechnungen (INV-003): nach Sitzplatz, nach Artikeln (auch Bruchteile einer Position),
 * gleichmäßig auf N Personen und nach frei gewähltem Betrag. Grundregel: Die Summe aller Teilbelege
 * entspricht exakt der Bestellsumme, je Steuerklasse und insgesamt.
 *
 * Verfahren:
 * - **Positionen** (Sitzplatz, Artikel, ganze Rechnung): Jede Teilrechnung nimmt einen Bruchteil von
 *   Positionen. Der Betrag ergibt sich kumulativ: gerundet(Brutto × bisher + neu) − gerundet(Brutto × bisher).
 *   Ist eine Position vollständig abgerechnet, ist ihre Summe daher exakt ihr Betrag.
 * - **Betrag** (gleichmäßig, frei): Die Teilrechnung nimmt einen Betrag aus dem offenen Rest. Er wird
 *   anteilig nach den offenen Beträgen je Steuerklasse aufgeteilt (Q-LEG-12, DEC-065). Die letzte
 *   Teilrechnung nimmt den exakten Rest.
 * Nach einer Teilrechnung nach Betrag folgen nur noch Teilrechnungen nach Betrag.
 */

export interface TaxShare {
  taxClassId: string;
  grossCents: number;
}

/** Abrechenbare Position: aktive Menge, Rabatte (Position und anteiliger Bestellrabatt) und Steueranteile */
export interface BillableLine {
  lineId: string;
  name: string;
  seat: number | null;
  quantity: number;
  unitPriceCents: number;
  grossBeforeDiscountCents: number;
  /** Positionsrabatt + anteiliger Bestellrabatt (TAX-009) */
  discountCents: number;
  grossCents: number;
  /** Summe = grossCents */
  shares: TaxShare[];
  /** Modifier und Menübestandteile für den Beleg */
  details: string[];
}

function lineShares(l: OrderLine, grossCents: number): TaxShare[] {
  const comps = l.components;
  if (!comps || comps.length === 0) return [{ taxClassId: l.product.taxClassId, grossCents }];
  const method = l.product.menuTaxSplit ?? 'PROPORTIONAL_REFERENCE_PRICE';
  if (method === 'MENU_TAX_CLASS' || comps.some((c) => c.product.referencePriceCents === undefined)) {
    return [{ taxClassId: l.product.taxClassId, grossCents }];
  }
  const selections: MenuComponentSelection[] = comps.map((c) => ({
    slotId: c.slotId,
    productId: c.product.productId,
    referencePriceCents: c.product.referencePriceCents!,
    taxClassId: c.product.taxClassId,
    modifierDeltaCents: c.modifiers.reduce((s, m) => s + m.priceDeltaCents * m.quantity, 0),
  }));
  return splitMenuForTax(grossCents, selections, method, l.product.taxClassId);
}

/** Positionen einer Bestellung als Grundlage der Abrechnung; stornierte oder retournierte Mengen zählen nicht. */
export function billableLines(order: Order): BillableLine[] {
  const active = order.lines.filter((l) => activeQuantity(l) > 0);
  const totals = orderTotals({ ...order, lines: active });
  const nets = active.map((l) => lineGross(l) - lineDiscountCents(l));
  const orderShare = allocateProportionally(totals.orderDiscountCents, nets);
  return active.map((l, i) => {
    const before = lineGross(l);
    const discountCents = lineDiscountCents(l) + orderShare[i]!;
    const grossCents = before - discountCents;
    const qty = activeQuantity(l);
    return {
      lineId: l.lineId,
      name: l.product.name,
      seat: l.seat,
      quantity: qty,
      unitPriceCents: before / qty,
      grossBeforeDiscountCents: before,
      discountCents,
      grossCents,
      shares: lineShares(l, grossCents),
      details: [
        ...l.modifiers.map((m) => (m.quantity > 1 ? `${m.quantity}× ${m.name}` : m.name)),
        ...(l.components ?? []).map((c) => c.product.name),
      ],
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Abrechnungsstand
// ---------------------------------------------------------------------------------------------

/** Ein Ausschnitt einer Position auf einem Teilbeleg */
export interface BilledLinePart {
  lineId: string;
  fraction: Fraction;
  grossBeforeDiscountCents: number;
  discountCents: number;
  grossCents: number;
  shares: TaxShare[];
}

/** Inhalt eines Teilbelegs: Positionen oder ein Betrag aus dem offenen Rest */
export type BillPart =
  | { mode: 'ITEMS'; lines: BilledLinePart[] }
  | { mode: 'AMOUNT'; grossCents: number; shares: TaxShare[] };

interface LineProgress {
  fraction: Fraction;
  before: number;
  discount: number;
  gross: number;
  shares: Map<string, number>;
}

/** Was von einer Bestellung bereits abgerechnet ist (aus den ausgegebenen, nicht stornierten Teilbelegen) */
export interface BillingProgress {
  lines: Map<string, LineProgress>;
  amountMode: boolean;
  /** je Steuerklasse bereits nach Betrag abgerechnet */
  amountShares: Map<string, number>;
}

export function billingProgress(parts: readonly BillPart[]): BillingProgress {
  const progress: BillingProgress = { lines: new Map(), amountMode: false, amountShares: new Map() };
  for (const part of parts) {
    if (part.mode === 'AMOUNT') {
      progress.amountMode = true;
      for (const s of part.shares) progress.amountShares.set(s.taxClassId, (progress.amountShares.get(s.taxClassId) ?? 0) + s.grossCents);
      continue;
    }
    for (const l of part.lines) {
      const p = progress.lines.get(l.lineId) ?? { fraction: ZERO, before: 0, discount: 0, gross: 0, shares: new Map() };
      p.fraction = addFractions(p.fraction, l.fraction);
      p.before += l.grossBeforeDiscountCents;
      p.discount += l.discountCents;
      p.gross += l.grossCents;
      for (const s of l.shares) p.shares.set(s.taxClassId, (p.shares.get(s.taxClassId) ?? 0) + s.grossCents);
      progress.lines.set(l.lineId, p);
    }
  }
  return progress;
}

/** Offener Betrag je Steuerklasse (Reihenfolge stabil: Reihenfolge der Positionen, dann Klasse) */
export function remainingShares(lines: readonly BillableLine[], progress: BillingProgress): TaxShare[] {
  const rest = new Map<string, number>();
  for (const l of lines) {
    const p = progress.lines.get(l.lineId);
    for (const s of l.shares) rest.set(s.taxClassId, (rest.get(s.taxClassId) ?? 0) + s.grossCents - (p?.shares.get(s.taxClassId) ?? 0));
  }
  for (const [k, v] of progress.amountShares) rest.set(k, (rest.get(k) ?? 0) - v);
  return [...rest].map(([taxClassId, grossCents]) => ({ taxClassId, grossCents }));
}

export function remainingCents(lines: readonly BillableLine[], progress: BillingProgress): number {
  return remainingShares(lines, progress).reduce((s, x) => s + x.grossCents, 0);
}

/** Offener Bruchteil je Position (für Auswahl am POS) */
export function remainingFraction(line: BillableLine, progress: BillingProgress): Fraction {
  return subFractions(ONE, progress.lines.get(line.lineId)?.fraction ?? ZERO);
}

// ---------------------------------------------------------------------------------------------
// Teilbelege bilden
// ---------------------------------------------------------------------------------------------

export interface LineSelection {
  lineId: string;
  /** Anteil der Position; Standard: der ganze offene Rest */
  fraction?: Fraction;
}

function take(line: BillableLine, p: LineProgress | undefined, f: Fraction): BilledLinePart {
  const prev = p?.fraction ?? ZERO;
  const next = addFractions(prev, f);
  const cum = (cents: number, fr: Fraction) => applyFraction(cents, fr);
  // Betrag und Rabatt werden je für sich kumulativ gerundet; so bleiben beide nie negativ und ergeben
  // über alle Teilbelege exakt die Werte der Position. Der Betrag vor Rabatt ist deren Summe.
  const gross = isOne(next) ? line.grossCents - (p?.gross ?? 0) : cum(line.grossCents, next) - cum(line.grossCents, prev);
  const discount = isOne(next) ? line.discountCents - (p?.discount ?? 0) : cum(line.discountCents, next) - cum(line.discountCents, prev);
  const before = gross + discount;
  const restShares = line.shares.map((s) => Math.max(0, s.grossCents - (p?.shares.get(s.taxClassId) ?? 0)));
  const allocated = allocateProportionally(gross, restShares);
  return {
    lineId: line.lineId,
    fraction: f,
    grossBeforeDiscountCents: before,
    discountCents: discount,
    grossCents: gross,
    shares: line.shares.map((s, i) => ({ taxClassId: s.taxClassId, grossCents: allocated[i]! })).filter((s) => s.grossCents !== 0),
  };
}

/** Teilbeleg aus Positionen (nach Artikeln oder ganze Rechnung). */
export function billItems(lines: readonly BillableLine[], progress: BillingProgress, selection: readonly LineSelection[]): BillPart {
  if (progress.amountMode) throw new DomainError('SPLIT_INVALID', 'items cannot be billed after an amount split');
  if (selection.length === 0) throw new DomainError('SPLIT_INVALID', 'empty selection');
  const seen = new Set<string>();
  const parts: BilledLinePart[] = [];
  for (const sel of selection) {
    if (seen.has(sel.lineId)) throw new DomainError('SPLIT_INVALID', `line selected twice: ${sel.lineId}`);
    seen.add(sel.lineId);
    const line = lines.find((l) => l.lineId === sel.lineId);
    if (!line) throw new DomainError('SPLIT_INVALID', `unknown line: ${sel.lineId}`);
    const open = remainingFraction(line, progress);
    const f = sel.fraction ? fraction(sel.fraction.num, sel.fraction.den) : open;
    if (isZero(f) || compareFractions(f, open) > 0) throw new DomainError('SPLIT_INVALID', `fraction exceeds open part of line ${sel.lineId}`);
    parts.push(take(line, progress.lines.get(line.lineId), f));
  }
  return { mode: 'ITEMS', lines: parts };
}

/** Alle offenen Positionen eines Sitzplatzes */
export function billSeat(lines: readonly BillableLine[], progress: BillingProgress, seat: number): BillPart {
  const sel = lines.filter((l) => l.seat === seat && !isZero(remainingFraction(l, progress))).map((l) => ({ lineId: l.lineId }));
  if (sel.length === 0) throw new DomainError('SPLIT_INVALID', `nothing open for seat ${seat}`);
  return billItems(lines, progress, sel);
}

/** Alles Offene (ganze Rechnung oder Rest) */
export function billRemaining(lines: readonly BillableLine[], progress: BillingProgress): BillPart {
  if (progress.amountMode) return billAmount(lines, progress, remainingCents(lines, progress));
  const sel = lines.filter((l) => !isZero(remainingFraction(l, progress))).map((l) => ({ lineId: l.lineId }));
  if (sel.length === 0) throw new DomainError('SPLIT_INVALID', 'nothing open');
  return billItems(lines, progress, sel);
}

/** Teilbeleg über einen Betrag aus dem offenen Rest (frei gewählt oder Teil einer gleichmäßigen Teilung) */
export function billAmount(lines: readonly BillableLine[], progress: BillingProgress, amountCents: number): BillPart {
  const rest = remainingShares(lines, progress);
  const open = rest.reduce((s, x) => s + x.grossCents, 0);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > open) {
    throw new DomainError('SPLIT_INVALID', `amount must be between 1 and ${open} cents: ${amountCents}`);
  }
  const allocated = allocateProportionally(amountCents, rest.map((r) => Math.max(0, r.grossCents)));
  return {
    mode: 'AMOUNT',
    grossCents: amountCents,
    shares: rest.map((r, i) => ({ taxClassId: r.taxClassId, grossCents: allocated[i]! })).filter((s) => s.grossCents !== 0),
  };
}

/** Beträge einer gleichmäßigen Teilung des offenen Rests auf N Personen; Unterschied höchstens 1 Cent. */
export function equalSplitAmounts(openCents: number, persons: number): number[] {
  if (!Number.isInteger(persons) || persons < 2 || persons > 99) throw new DomainError('SPLIT_INVALID', `persons must be 2…99: ${persons}`);
  if (openCents < persons) throw new DomainError('SPLIT_INVALID', 'open amount too small for this split');
  return allocateProportionally(openCents, Array.from({ length: persons }, () => 1));
}

export function partGrossCents(part: BillPart): number {
  return part.mode === 'AMOUNT' ? part.grossCents : part.lines.reduce((s, l) => s + l.grossCents, 0);
}
