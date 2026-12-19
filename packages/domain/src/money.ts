/**
 * Geldbeträge sind ganzzahlige Cent (DB-004). Diese Hilfen verhindern versehentliche
 * Fließkommawerte schon an der Quelle.
 */
export type Cents = number & { readonly __brand: 'Cents' };

export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) throw new TypeError(`amount must be an integer number of cents: ${value}`);
  return value as Cents;
}

export function addCents(...values: Cents[]): Cents {
  return cents(values.reduce((sum, v) => sum + v, 0));
}

/** Basispunkte (1 % = 100), DB-005. */
export type BasisPoints = number & { readonly __brand: 'BasisPoints' };

export function basisPoints(value: number): BasisPoints {
  if (!Number.isInteger(value) || value < 0 || value > 1_000_000) {
    throw new RangeError(`basis points must be a non-negative integer: ${value}`);
  }
  return value as BasisPoints;
}
