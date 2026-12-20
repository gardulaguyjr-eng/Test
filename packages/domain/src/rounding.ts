/**
 * Ganzzahlige Rundungshilfen für Geldbeträge (DB-004, DB-005). Alle Rechnungen laufen über BigInt,
 * damit auch Zwischenergebnisse wie Cent × Basispunkte nie ungenau werden.
 */

/** Ganzzahlige Division mit kaufmännischer Rundung (halb von null weg). */
export function divRoundHalfAwayFromZero(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('division by zero');
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (d * 2n);
  return negative ? -q : q;
}

function toSafeNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`result out of safe integer range: ${value}`);
  return n;
}

/** a × b / c, kaufmännisch gerundet, für ganzzahlige Eingaben. */
export function mulDivRound(a: number, b: number, c: number): number {
  for (const v of [a, b, c]) {
    if (!Number.isSafeInteger(v)) throw new TypeError(`integer expected: ${v}`);
  }
  return toSafeNumber(divRoundHalfAwayFromZero(BigInt(a) * BigInt(b), BigInt(c)));
}

/**
 * Verteilt einen ganzzahligen Betrag proportional zu Gewichten (Methode der größten Reste).
 * Die Summe der Anteile ist immer exakt `total`. Bei gleichen Resten gewinnt der frühere Index,
 * damit das Ergebnis deterministisch ist.
 */
export function allocateProportionally(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total)) throw new TypeError(`integer expected: ${total}`);
  if (weights.length === 0) {
    if (total !== 0) throw new RangeError('cannot allocate a non-zero amount without weights');
    return [];
  }
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) throw new RangeError(`weights must be non-negative integers: ${w}`);
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    // keine Gewichte: gleichmäßig verteilen
    return allocateProportionally(total, weights.map(() => 1));
  }
  const sign = total < 0 ? -1n : 1n;
  const abs = BigInt(Math.abs(total));
  const bigSum = BigInt(sum);
  const shares = weights.map((w, index) => {
    const exact = abs * BigInt(w);
    return { index, base: exact / bigSum, remainder: exact % bigSum };
  });
  let rest = abs - shares.reduce((a, s) => a + s.base, 0n);
  const order = [...shares].sort((x, y) => (y.remainder > x.remainder ? 1 : y.remainder < x.remainder ? -1 : x.index - y.index));
  for (const s of order) {
    if (rest === 0n) break;
    s.base += 1n;
    rest -= 1n;
  }
  return shares.map((s) => toSafeNumber(s.base * sign));
}
