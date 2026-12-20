import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { flattenKeys, messages, UI_LOCALES } from '@boho/translations';
import { readCookie } from './lib/api';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) && !p.endsWith('.test.ts') ? [p] : [];
  });

describe('[I18N-001] [I18N-003] Backoffice-Texte', () => {
  it('[I18N-003] jeder verwendete Übersetzungsschlüssel existiert in fr, de und en', () => {
    const used = new Set<string>();
    for (const f of files(SRC)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(30);
    for (const locale of UI_LOCALES) {
      const keys = new Set(flattenKeys(messages[locale]));
      for (const k of used) expect(keys.has(k), `${locale}: ${k}`).toBe(true);
    }
  });

  it('[I18N-001] Rollennamen aller Systemrollen sind übersetzt', () => {
    for (const locale of UI_LOCALES) {
      const names = (messages[locale] as { roleNames: Record<string, string> }).roleNames;
      for (const key of ['OWNER', 'MANAGER', 'ACCOUNTING', 'SERVICE', 'BAR', 'KITCHEN', 'HOST', 'TEMPORARY_STAFF']) {
        expect(names[key], `${locale}: ${key}`).toBeTruthy();
      }
    }
  });
});

describe('[SEC-005] CSRF-Cookie', () => {
  it('[SEC-005] liest den Double-Submit-Cookie', () => {
    expect(readCookie('a=1; boho_csrf=abc%3D; b=2', 'boho_csrf')).toBe('abc=');
    expect(readCookie('a=1', 'boho_csrf')).toBeUndefined();
  });
});

describe('[DB-005] [CAT-009] Betragseingabe ohne Fließkomma', async () => {
  const { bpToPercent, centsToInput, parseBp, parseCents } = await import('./lib/money');
  it('[DB-005] wandelt Eingaben exakt in Cent um', () => {
    expect(parseCents('12,50')).toBe(1250);
    expect(parseCents('12.5')).toBe(1250);
    expect(parseCents(' 7 € ')).toBe(700);
    expect(parseCents('0,07')).toBe(7);
    expect(parseCents('19.99')).toBe(1999);
  });
  it('[DB-005] lehnt ungültige Beträge ab', () => {
    for (const bad of ['', '-1', '1,234', 'abc', '1.2.3', '12,']) expect(parseCents(bad), bad).toBeNull();
  });
  it('[I18N-005] formatiert Cent je Sprache', () => {
    expect(centsToInput(1250, 'fr')).toBe('12,50');
    expect(centsToInput(1250, 'en')).toBe('12.50');
    expect(centsToInput(-205, 'de')).toBe('-2,05');
  });
  it('[TAX-001] Prozent ↔ Basispunkte', () => {
    expect(parseBp('17')).toBe(1700);
    expect(parseBp('8,5 %')).toBe(850);
    expect(parseBp('101')).toBeNull();
    expect(bpToPercent(950, 'de')).toBe('9,50 %');
  });
});
