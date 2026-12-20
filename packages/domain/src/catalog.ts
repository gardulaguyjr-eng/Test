/**
 * Die 14 Hauptallergene nach Anhang II der EU-Verordnung 1169/2011 (CAT-007). Globaler Katalog im
 * Code wie der Permission-Katalog (DB-002 Ausnahme „Allergen-Katalog“); die Bezeichnungen stehen in den
 * Übersetzungsdateien unter `allergens.<key>`.
 */
export const ALLERGEN_KEYS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soybeans',
  'milk',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
] as const;

export type AllergenKey = (typeof ALLERGEN_KEYS)[number];

const ALLERGEN_SET: ReadonlySet<string> = new Set(ALLERGEN_KEYS);

export function isAllergenKey(value: string): value is AllergenKey {
  return ALLERGEN_SET.has(value);
}

/** Vereinigung der Allergene von Artikel und gewählten Modifier-Optionen, in Katalogreihenfolge. */
export function combineAllergens(...lists: readonly (readonly string[])[]): AllergenKey[] {
  const present = new Set(lists.flat());
  return ALLERGEN_KEYS.filter((k) => present.has(k));
}
