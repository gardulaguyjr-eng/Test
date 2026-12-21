import { divRoundHalfAwayFromZero } from '../rounding.js';
import { DomainError } from '../tax.js';

/**
 * Bruchteile für das Teilen von Positionen (INV-003): exakt als Zähler/Nenner (DB-006), nie als
 * Kommazahl. Ein Bruchteil bezieht sich auf die ganze Position, z. B. 1/3 = „eine von drei Einheiten“
 * oder 1/6 = „halbe Einheit von drei“.
 */
export interface Fraction {
  num: number;
  den: number;
}

export const ZERO: Fraction = { num: 0, den: 1 };
export const ONE: Fraction = { num: 1, den: 1 };
const MAX_DEN = 1_000_000;

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x || 1;
}

export function fraction(num: number, den = 1): Fraction {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den <= 0 || num < 0) {
    throw new DomainError('SPLIT_INVALID', `invalid fraction ${num}/${den}`);
  }
  const g = gcd(num, den);
  const r = { num: num / g, den: den / g };
  if (r.den > MAX_DEN) throw new DomainError('SPLIT_INVALID', `denominator too large: ${den}`);
  return r;
}

export function addFractions(a: Fraction, b: Fraction): Fraction {
  return fraction(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subFractions(a: Fraction, b: Fraction): Fraction {
  const num = a.num * b.den - b.num * a.den;
  if (num < 0) throw new DomainError('SPLIT_INVALID', 'negative fraction');
  return fraction(num, a.den * b.den);
}

export function compareFractions(a: Fraction, b: Fraction): number {
  return Math.sign(a.num * b.den - b.num * a.den);
}

export const isZero = (f: Fraction) => f.num === 0;
export const isOne = (f: Fraction) => f.num === f.den;

/** Betrag × Bruchteil, kaufmännisch gerundet */
export function applyFraction(cents: number, f: Fraction): number {
  return Number(divRoundHalfAwayFromZero(BigInt(cents) * BigInt(f.num), BigInt(f.den)));
}
