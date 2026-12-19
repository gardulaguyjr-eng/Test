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
