#!/usr/bin/env node
// Übersetzungsprüfung (TST-019, I18N-001, I18N-003): fr/de/en haben dieselben Schlüssel,
// keine leeren Texte, lb nur mit bekannten Schlüsseln, jeder im Code verwendete Schlüssel existiert.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT } from './requirements.mjs';

const dir = join(ROOT, 'packages/translations/src/locales');
const load = (l) => JSON.parse(readFileSync(join(dir, `${l}.json`), 'utf8'));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));

const errors = [];
const base = new Map(flat(load('fr')));
for (const l of ['de', 'en']) {
  const m = new Map(flat(load(l)));
  for (const k of base.keys()) if (!m.has(k)) errors.push(`${l}: Schlüssel fehlt: ${k}`);
  for (const k of m.keys()) if (!base.has(k)) errors.push(`${l}: unbekannter Schlüssel: ${k}`);
  for (const [k, v] of m) if (typeof v !== 'string' || !v.trim()) errors.push(`${l}: leerer Text: ${k}`);
}
for (const [k, v] of base) if (typeof v !== 'string' || !v.trim()) errors.push(`fr: leerer Text: ${k}`);
for (const [k] of flat(load('lb'))) if (!base.has(k)) errors.push(`lb: unbekannter Schlüssel: ${k}`);

// Verwendete Schlüssel in den Oberflächen: t('a.b')
function walk(d, out = []) {
  for (const f of readdirSync(d)) {
    if (['node_modules', '.next', 'dist'].includes(f)) continue;
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}
for (const app of ['apps/admin-web/src']) {
  for (const f of walk(join(ROOT, app))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
      if (!base.has(m[1])) errors.push(`${relative(ROOT, f)}: unbekannter Schlüssel ${m[1]}`);
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`check-i18n: OK (${base.size} Schlüssel je Sprache)`);
