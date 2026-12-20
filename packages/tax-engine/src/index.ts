/**
 * @boho/tax-engine – Fassade der Steuerermittlung (TAX-001…003, TAX-005).
 * Die Rechenregeln liegen einmalig in `@boho/domain` (ARC-009, DEC-004). Steuersätze stehen nie
 * im Code, sondern kommen aus der Konfiguration (TAX-001).
 */
export { DomainError, findOverlappingTaxRules, resolveTaxRate, splitGross, splitMenuForTax, summarizeTaxes } from '@boho/domain';
export type {
  GrossSplit,
  MenuTaxSplitMethod,
  SaleContext,
  SaleContextRule,
  TaxClassShare,
  TaxedAmount,
  TaxQuery,
  TaxRateRule,
  TaxRoundingMode,
  TaxSummaryRow,
} from '@boho/domain';
