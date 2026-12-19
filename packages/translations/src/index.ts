import fr from './locales/fr.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };
import lb from './locales/lb.json' with { type: 'json' };

export type Messages = typeof fr;
export type Locale = 'fr' | 'de' | 'en' | 'lb';
export const UI_LOCALES = ['fr', 'de', 'en'] as const;
export type UiLocale = (typeof UI_LOCALES)[number];
export const DEFAULT_LOCALE: UiLocale = 'fr';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** fr ist Referenz und Rückfallsprache (I18N-001/I18N-002). */
export const messages: { fr: Messages; de: Messages; en: Messages; lb: DeepPartial<Messages> } = { fr, de, en, lb };

export function isUiLocale(v: unknown): v is UiLocale {
  return typeof v === 'string' && (UI_LOCALES as readonly string[]).includes(v);
}

function lookup(tree: unknown, path: string[]): string | undefined {
  let cur: unknown = tree;
  for (const p of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return typeof cur === 'string' ? cur : undefined;
}

/**
 * Übersetzt einen Schlüssel ("login.title"). Fehlt er in der Sprache, wird die
 * konfigurierbare Ersatzsprache verwendet (I18N-005, Standard fr);
 * fehlt er ganz, wird der Schlüssel zurückgegeben (sichtbar, aber kein Absturz).
 * Platzhalter: {name}.
 */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
  fallback: UiLocale = DEFAULT_LOCALE,
): string {
  const path = key.split('.');
  const text = lookup(messages[locale], path) ?? lookup(messages[fallback], path) ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Liefert alle Blattschlüssel eines Übersetzungsbaums ("a.b.c"). */
export function flattenKeys(tree: unknown, prefix = ''): string[] {
  if (tree === null || typeof tree !== 'object') return [prefix];
  return Object.entries(tree as Record<string, unknown>).flatMap(([k, v]) => flattenKeys(v, prefix ? `${prefix}.${k}` : k));
}

/** Fehlende Schlüssel einer Sprache gegenüber fr (für die Markierung im Backoffice, I18N-005). */
export function missingKeys(locale: Locale): string[] {
  const have = new Set(flattenKeys(messages[locale]));
  return flattenKeys(messages.fr).filter((k) => !have.has(k));
}

const intlLocale: Record<Locale, string> = { fr: 'fr-LU', de: 'de-LU', en: 'en-GB', lb: 'lb-LU' };

/** Betrag in Cent → lokal formatierter Eurobetrag, z. B. „12,50 €“ (I18N-006). */
export function formatMoney(cents: number | bigint, locale: Locale): string {
  const value = typeof cents === 'bigint' ? cents : BigInt(cents);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const euros = abs / 100n;
  const rest = Number(abs % 100n);
  // Ganzzahlige Formatierung der Euro, Cent separat: keine Fließkomma-Rundung bei großen Beträgen.
  const nf = new Intl.NumberFormat(intlLocale[locale], { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
  const parts = nf.formatToParts(negative ? -1.5 : 1.5);
  return parts
    .map((p) => {
      if (p.type === 'integer') return new Intl.NumberFormat(intlLocale[locale], { useGrouping: true }).format(euros);
      if (p.type === 'fraction') return String(rest).padStart(2, '0');
      return p.value;
    })
    .join('');
}

/** UTC-Zeitpunkt → Datum/Uhrzeit in der Standort-Zeitzone (GEN-002, I18N-006). */
export function formatDateTime(instant: Date | string, locale: Locale, timeZone = 'Europe/Luxembourg'): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return new Intl.DateTimeFormat(intlLocale[locale], { dateStyle: 'short', timeStyle: 'short', timeZone }).format(d);
}
