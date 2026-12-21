import { DomainError } from '../tax.js';

/**
 * Kanonisches JSON für Prüfsummen (INV-009, CASH-012, RPT-009): Schlüssel sortiert, keine Leerzeichen,
 * `undefined` weggelassen. Nur ganze Zahlen sind erlaubt (DB-004), damit dieselben Daten auf jedem
 * System dieselbe Zeichenkette und damit denselben Hash ergeben. Gehasht wird auf Bridge und Cloud
 * (SHA-256); diese Funktion selbst braucht keine Kryptobibliothek und läuft auch im Browser.
 */
export function canonicalJson(value: unknown): string {
  return write(value, new Set());
}

function write(value: unknown, seen: Set<object>): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) throw new DomainError('CANONICAL_INVALID', `only safe integers allowed: ${value}`);
      return String(value);
    case 'string':
      return JSON.stringify(value.normalize('NFC'));
    case 'object': {
      if (seen.has(value)) throw new DomainError('CANONICAL_INVALID', 'circular structure');
      seen.add(value);
      try {
        if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : write(v, seen))).join(',')}]`;
        if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
          throw new DomainError('CANONICAL_INVALID', 'only plain objects allowed');
        }
        const entries = Object.entries(value as Record<string, unknown>)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${write(v, seen)}`).join(',')}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new DomainError('CANONICAL_INVALID', `unsupported type: ${typeof value}`);
  }
}
