import { mulDivRound } from './rounding.js';
import { isInDateRange } from './schedule.js';

/**
 * Steuerermittlung (TAX-001…003). Steuersätze stehen nie im Code, sondern kommen aus der
 * Konfiguration (Steuerklasse × Verkaufsart × Gültigkeitszeitraum). Bruttopreise sind führend.
 */

export type SaleContext = 'DINE_IN' | 'TAKEAWAY';
export type SaleContextRule = SaleContext | 'ANY';

export interface TaxRateRule {
  taxClassId: string;
  saleContext: SaleContextRule;
  /** Steuersatz in Basispunkten (1 % = 100), DB-005 */
  rateBp: number;
  /** erster Gültigkeitstag (Leistungsdatum, YYYY-MM-DD) */
  validFrom: string;
  /** letzter Gültigkeitstag einschließlich, offen wenn leer */
  validTo?: string | null;
}

export type DomainErrorCode =
  | 'TAX_RATE_MISSING'
  | 'TAX_RATE_AMBIGUOUS'
  | 'TAX_RATE_INVALID'
  | 'PRICE_INVALID'
  | 'QUANTITY_INVALID'
  | 'DISCOUNT_INVALID'
  | 'MODIFIER_GROUP_INVALID'
  | 'MENU_INVALID'
  | 'SPLIT_INVALID'
  | 'CANONICAL_INVALID'
  | 'PAYMENT_INVALID'
  | 'PAYMENT_TRANSITION_INVALID'
  | 'CASH_INVALID';

/** Fachlicher Fehler der Domänenlogik mit stabilem Code (für Übersetzung und API-Antworten). */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export interface TaxQuery {
  taxClassId: string;
  saleContext: SaleContext;
  /** Leistungsdatum YYYY-MM-DD (Geschäftstag) */
  serviceDate: string;
}

function assertRule(rule: TaxRateRule): void {
  if (!Number.isInteger(rule.rateBp) || rule.rateBp < 0 || rule.rateBp > 10_000) {
    throw new DomainError('TAX_RATE_INVALID', `invalid tax rate for class ${rule.taxClassId}: ${rule.rateBp}`);
  }
  if (rule.validTo && rule.validTo < rule.validFrom) {
    throw new DomainError('TAX_RATE_INVALID', `tax rate for class ${rule.taxClassId} ends before it starts`);
  }
}

/**
 * Ermittelt den Steuersatz (TAX-002). Eine Regel für die konkrete Verkaufsart hat Vorrang vor
 * `ANY`. Gibt es keine oder mehrere gleichrangige passende Regeln, ist die Konfiguration fehlerhaft:
 * dann wird nicht geraten, sondern abgebrochen.
 */
export function resolveTaxRate(rules: readonly TaxRateRule[], query: TaxQuery): number {
  const matching = rules.filter((r) => {
    if (r.taxClassId !== query.taxClassId) return false;
    if (r.saleContext !== 'ANY' && r.saleContext !== query.saleContext) return false;
    assertRule(r);
    return isInDateRange({ validFrom: r.validFrom, validTo: r.validTo ?? null }, query.serviceDate);
  });
  const specific = matching.filter((r) => r.saleContext === query.saleContext);
  const candidates = specific.length > 0 ? specific : matching;
  if (candidates.length === 0) {
    throw new DomainError(
      'TAX_RATE_MISSING',
      `no tax rate for class ${query.taxClassId}, ${query.saleContext}, ${query.serviceDate}`,
    );
  }
  if (candidates.length > 1) {
    throw new DomainError(
      'TAX_RATE_AMBIGUOUS',
      `overlapping tax rates for class ${query.taxClassId}, ${query.saleContext}, ${query.serviceDate}`,
    );
  }
  return candidates[0]!.rateBp;
}

/**
 * Prüft eine Regelmenge auf Überschneidungen gleicher Klasse und Verkaufsart (für die Pflege im
 * Backoffice, bevor gespeichert wird). Liefert die Paare überlappender Regeln (Indizes).
 */
export function findOverlappingTaxRules(rules: readonly TaxRateRule[]): [number, number][] {
  const overlaps: [number, number][] = [];
  rules.forEach(assertRule);
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      const a = rules[i]!;
      const b = rules[j]!;
      if (a.taxClassId !== b.taxClassId || a.saleContext !== b.saleContext) continue;
      const aEnd = a.validTo ?? '9999-12-31';
      const bEnd = b.validTo ?? '9999-12-31';
      if (a.validFrom <= bEnd && b.validFrom <= aEnd) overlaps.push([i, j]);
    }
  }
  return overlaps;
}

export interface GrossSplit {
  grossCents: number;
  netCents: number;
  taxCents: number;
}

/** Zerlegt einen Bruttobetrag in Netto und Steuer (TAX-003): Steuer = Brutto × Satz / (1 + Satz), kaufmännisch gerundet. */
export function splitGross(grossCents: number, rateBp: number): GrossSplit {
  if (!Number.isSafeInteger(grossCents)) throw new DomainError('PRICE_INVALID', `integer cents expected: ${grossCents}`);
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new DomainError('TAX_RATE_INVALID', `invalid tax rate: ${rateBp}`);
  }
  const taxCents = mulDivRound(grossCents, rateBp, 10_000 + rateBp);
  return { grossCents, netCents: grossCents - taxCents, taxCents };
}

export interface TaxedAmount {
  grossCents: number;
  rateBp: number;
}

export interface TaxSummaryRow extends GrossSplit {
  rateBp: number;
}

/**
 * Rundungsverfahren der Steuerzusammenfassung. `PER_RATE`: Brutto je Satz summieren, dann einmal
 * zerlegen (Vorschlag Q-LEG-04). `PER_LINE`: jede Position zerlegen, Ergebnisse summieren.
 * Die endgültige Festlegung trifft der Fiduciaire (Phase 3); beide Verfahren sind konfigurierbar.
 */
export type TaxRoundingMode = 'PER_RATE' | 'PER_LINE';

export function summarizeTaxes(amounts: readonly TaxedAmount[], mode: TaxRoundingMode = 'PER_RATE'): TaxSummaryRow[] {
  const byRate = new Map<number, TaxSummaryRow>();
  for (const a of amounts) {
    const row = byRate.get(a.rateBp) ?? { rateBp: a.rateBp, grossCents: 0, netCents: 0, taxCents: 0 };
    if (mode === 'PER_LINE') {
      const s = splitGross(a.grossCents, a.rateBp);
      row.netCents += s.netCents;
      row.taxCents += s.taxCents;
    }
    row.grossCents += a.grossCents;
    byRate.set(a.rateBp, row);
  }
  const rows = [...byRate.values()].sort((x, y) => x.rateBp - y.rateBp);
  if (mode === 'PER_RATE') {
    return rows.map((r) => ({ rateBp: r.rateBp, ...splitGross(r.grossCents, r.rateBp) }));
  }
  return rows;
}
