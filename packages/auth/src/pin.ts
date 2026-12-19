/** PIN-Regeln für Mitarbeiter (AUTH-013): 4–6 Ziffern, keine trivialen Folgen. */
export type PinViolation = 'FORMAT' | 'TRIVIAL';

export function checkPinPolicy(pin: string): PinViolation[] {
  if (!/^\d{4,6}$/.test(pin)) return ['FORMAT'];
  const digits = [...pin].map(Number);
  const allSame = digits.every((d) => d === digits[0]);
  const ascending = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 1) % 10);
  const descending = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 9) % 10);
  return allSame || ascending || descending ? ['TRIVIAL'] : [];
}
