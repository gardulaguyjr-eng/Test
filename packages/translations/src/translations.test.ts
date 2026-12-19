import { describe, expect, it } from 'vitest';
import { ERROR_CODES, SYSTEM_ROLE_KEYS_FOR_TEST } from './test-fixtures.js';
import { flattenKeys, formatDateTime, formatMoney, messages, missingKeys, translate } from './index.js';

describe('[I18N-001] Übersetzungsdateien', () => {
  const frKeys = new Set(flattenKeys(messages.fr));

  it('[I18N-001] de und en haben exakt dieselben Schlüssel wie fr', () => {
    expect(new Set(flattenKeys(messages.de))).toEqual(frKeys);
    expect(new Set(flattenKeys(messages.en))).toEqual(frKeys);
  });

  it('[I18N-001] keine leeren Texte', () => {
    for (const loc of ['fr', 'de', 'en'] as const) {
      for (const key of frKeys) expect(translate(loc, key).trim().length, `${loc}:${key}`).toBeGreaterThan(0);
    }
  });

  it('[I18N-002] lb enthält nur Schlüssel, die es in fr gibt, und fällt sonst auf fr zurück', () => {
    for (const key of flattenKeys(messages.lb)) expect(frKeys.has(key), key).toBe(true);
    expect(translate('lb', 'common.loading')).toBe('Gëtt gelueden…');
    expect(translate('lb', 'login.title')).toBe(translate('fr', 'login.title'));
  });

  it('[I18N-003] jeder API-Fehlercode hat eine Übersetzung', () => {
    for (const code of ERROR_CODES) expect(frKeys.has(`errors.${code}`), code).toBe(true);
    expect(Object.keys(messages.fr.errors).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('[I18N-001] jede Systemrolle hat einen übersetzten Namen', () => {
    for (const key of SYSTEM_ROLE_KEYS_FOR_TEST) expect(frKeys.has(`roleNames.${key}`), key).toBe(true);
  });

  it('[I18N-001] Platzhalter und unbekannte Schlüssel', () => {
    expect(translate('de', 'gibt.es.nicht')).toBe('gibt.es.nicht');
    expect(translate('en', 'common.save')).toBe('Save');
  });
});

describe('[I18N-005] [I18N-006] Ersatzsprache und Formatierung', () => {
  it('[I18N-005] Ersatzsprache ist konfigurierbar, fehlende Schlüssel werden ermittelt', () => {
    expect(translate('lb', 'login.title', undefined, 'de')).toBe('Anmeldung');
    expect(missingKeys('de')).toEqual([]);
    expect(missingKeys('lb')).toContain('login.title');
  });

  it('[I18N-006] Beträge je Sprache', () => {
    const nbsp = /[\u00a0\u202f]/g;
    expect(formatMoney(1250, 'fr').replace(nbsp, ' ')).toBe('12,50 €');
    expect(formatMoney(1250, 'de').replace(nbsp, ' ')).toBe('12,50 €');
    expect(formatMoney(1250, 'en')).toBe('€12.50');
    expect(formatMoney(-5, 'en')).toBe('-€0.05');
    expect(formatMoney(123456789012345n, 'en')).toBe('€1,234,567,890,123.45');
  });

  it('[I18N-006] [GEN-002] Datum in Europe/Luxembourg, auch über die Zeitumstellung', () => {
    expect(formatDateTime('2026-07-01T10:00:00Z', 'de')).toContain('12:00');
    expect(formatDateTime('2026-12-01T10:00:00Z', 'de')).toContain('11:00');
  });
});
