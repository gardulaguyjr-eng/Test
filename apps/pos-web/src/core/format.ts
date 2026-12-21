/** Anzeigeformate der Kasse: Beträge exakt aus Cent (DB-005), Zeiten in Europe/Luxembourg (GEN-004) */
export const UI_TIME_ZONE = 'Europe/Luxembourg';

export function formatCents(cents: number, locale: string): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('cents must be an integer');
  const abs = Math.abs(cents);
  const decimal = `${cents < 0 ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  // Zeichenketten-Eingabe: exakte Dezimalformatierung ohne Fließkomma (ECMA-402 Intl.NumberFormat v3)
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(decimal as Intl.StringNumericLiteral);
}

export function formatTime(iso: string, locale: string, timeZone = UI_TIME_ZONE): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
}

/** Minuten seit einem Zeitpunkt (Tischzeit, TBL-010) */
export function minutesSince(iso: string | null, nowMs: number): number | null {
  return iso ? Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000)) : null;
}
