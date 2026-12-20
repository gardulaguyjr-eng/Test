/**
 * @boho/pricing-engine – Fassade der Preisermittlung (CAT-003…006, CAT-009…011, POS-012, POS-013, POS-015).
 * Die Rechenregeln liegen einmalig in `@boho/domain` (ARC-009, DEC-004), damit Tablet, Bridge und
 * Cloud identisch rechnen. Dieses Paket bündelt nur die öffentliche Schnittstelle.
 */
export {
  allocateOrderDiscount,
  applicablePriceLists,
  assertModifierGroup,
  checkAvailability,
  computeLine,
  computeMenuPrice,
  discountAmount,
  discountEquivalentBp,
  isDiscountWithinLimit,
  modifierDeltaCents,
  ON_THE_HOUSE,
  resolvePrice,
  validateMenuSelection,
  validateModifierSelection,
} from '@boho/domain';
export type {
  AvailabilityDef,
  AvailabilityResult,
  Discount,
  LineAmounts,
  LineInput,
  MenuComponentSelection,
  MenuIssue,
  MenuPriceRule,
  MenuSlotDef,
  ModifierGroupDef,
  ModifierIssue,
  ModifierSelection,
  PriceEntry,
  PriceListDef,
  PriceQuery,
  ResolvedPrice,
  UnavailableReason,
} from '@boho/domain';
