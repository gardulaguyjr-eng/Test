/**
 * Betragseingabe im Backoffice ohne Fließkommazahlen (DB-005): „12,50“, „12.5“ oder „12“ → 1250 Cent.
 * Gibt null zurück, wenn die Eingabe kein gültiger nicht-negativer Betrag mit höchstens 2 Nachkommastellen ist.
 */
export function parseCents(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, '');
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

/** Cent → Eingabetext „12,50“ bzw. „12.50“ je Sprache (nur Ganzzahlarithmetik). */
export function centsToInput(cents: number, locale: string): string {
  const sep = locale === 'en' ? '.' : ',';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}${sep}${String(abs % 100).padStart(2, '0')}`;
}

/** Basispunkte → Prozenttext („900“ → „9,00 %“). */
export function bpToPercent(bp: number, locale: string): string {
  return `${centsToInput(bp, locale)} %`;
}

/** Prozenteingabe → Basispunkte („17“ → 1700, „8,5“ → 850). */
export function parseBp(input: string): number | null {
  const v = parseCents(input.replace('%', ''));
  return v !== null && v <= 10_000 ? v : null;
}
