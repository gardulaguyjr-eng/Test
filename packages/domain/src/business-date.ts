/**
 * Geschäftstag (GEN-003, DB-003): Zeitpunkte werden in UTC gespeichert; der Geschäftstag
 * ergibt sich aus der Ortszeit des Standorts und einer Tagesgrenze (z. B. "05:00").
 * Ein Verkauf um 01:30 Ortszeit gehört bei Grenze 05:00 zum Vortag.
 */

const CUTOFF = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Zerlegt einen Zeitpunkt in Ortszeit-Bestandteile einer IANA-Zeitzone. */
export function toLocalParts(instant: Date, timeZone: string): LocalDateTimeParts {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

export function parseCutoff(cutoff: string): { hour: number; minute: number } {
  const m = CUTOFF.exec(cutoff);
  if (!m) throw new RangeError(`invalid business day cutoff: ${cutoff}`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** Liefert den Geschäftstag als ISO-Datum (YYYY-MM-DD). */
export function businessDate(instant: Date, timeZone: string, cutoff = '05:00'): string {
  if (Number.isNaN(instant.getTime())) throw new RangeError('invalid instant');
  const { hour: ch, minute: cm } = parseCutoff(cutoff);
  const local = toLocalParts(instant, timeZone);
  const minutesOfDay = local.hour * 60 + local.minute;
  const date = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (minutesOfDay < ch * 60 + cm) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Prüft, ob eine Zeitzone vom Laufzeitsystem unterstützt wird. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}
