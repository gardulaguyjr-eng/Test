#!/usr/bin/env node
// Rückverfolgbarkeit Anforderung → Tests (TST-001, TST-002).
// Aufruf: node scripts/traceability.mjs [--phase 1] [--check]
//   --phase N  Phase(n) bis einschließlich N gelten als abgeschlossen
//   --check    Exit-Code 1, wenn eine MUST-Anforderung dieser Phasen weder Test noch begründete Ausnahme hat
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadRequirements, ROOT } from './requirements.mjs';

const args = process.argv.slice(2);
const phase = Number(args[args.indexOf('--phase') + 1] || 1);
const check = args.includes('--check');

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    if (['node_modules', 'dist', '.next', '.turbo', 'generated', '.git'].includes(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(test|int\.test|spec)\.ts$/.test(f)) out.push(p);
  }
  return out;
}

// Testnamen: it('…'), test('…'), describe('…') mit [ID]-Markierungen
const NAME = /\b(?:it|test|describe)(?:\.\w+)?\(\s*(['"`])((?:(?!\1).)*)\1/g;
const ID = /\[([A-Z]{2,5}-\d{3})\]/g;

const reqs = loadRequirements();
const coverage = new Map();
const unknown = [];
for (const file of [...walk(join(ROOT, 'apps')), ...walk(join(ROOT, 'packages'))]) {
  const rel = relative(ROOT, file);
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(NAME)) {
    for (const id of m[2].matchAll(ID)) {
      if (!reqs.has(id[1])) unknown.push(`${id[1]} (${rel})`);
      if (!coverage.has(id[1])) coverage.set(id[1], []);
      coverage.get(id[1]).push(`${rel}: ${m[2].replace(/\|/g, '/')}`);
    }
  }
}

// Skripttests (z. B. infrastructure/bridge/test/*.test.sh): IDs in Kommentarzeilen am Dateianfang
function walkShell(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walkShell(p, out);
    else if (/(\.test|-smoke)\.sh$/.test(f)) out.push(p);
  }
  return out;
}
for (const file of walkShell(join(ROOT, 'infrastructure'))) {
  const rel = relative(ROOT, file);
  const header = [];
  for (const line of readFileSync(file, 'utf8').split('\n').slice(1)) {
    if (!line.startsWith('#')) break;
    header.push(line.replace(/^#\s?/, ''));
  }
  const title = header[0] ?? rel;
  for (const id of header.join(' ').matchAll(ID)) {
    if (!reqs.has(id[1])) unknown.push(`${id[1]} (${rel})`);
    if (!coverage.has(id[1])) coverage.set(id[1], []);
    coverage.get(id[1]).push(`${rel}: ${title.replace(/\|/g, '/')}`);
  }
}
// Ausnahmen: | ID | Art | Begründung / Nachweis |
const exceptions = new Map();
for (const line of readFileSync(join(ROOT, 'docs/testing/traceability-exceptions.md'), 'utf8').split('\n')) {
  const m = /^\|\s*([A-Z]{2,5}-\d{3})\s*\|\s*([^|]+)\|\s*([^|]+)\|/.exec(line);
  if (m) exceptions.set(m[1], { kind: m[2].trim(), reason: m[3].trim() });
}

const due = [...reqs.values()].filter((r) => r.priority === 'MUST' && r.firstPhase <= phase).sort((a, b) => a.id.localeCompare(b.id));
const missing = due.filter((r) => !coverage.has(r.id) && !exceptions.has(r.id));
const staleExceptions = [...exceptions.keys()].filter((id) => coverage.has(id));

const lines = [
  '# Rückverfolgbarkeitsmatrix',
  '',
  `Automatisch erzeugt von \`scripts/traceability.mjs --phase ${phase}\` – nicht von Hand bearbeiten.`,
  'Ergebnis der Tests: siehe CI-Lauf desselben Commits (die Pipeline schlägt fehl, sobald ein Test fehlschlägt).',
  '',
  `- MUST-Anforderungen mit Start bis Phase ${phase}: **${due.length}**`,
  `- durch automatisierte Tests abgedeckt: **${due.filter((r) => coverage.has(r.id)).length}**`,
  `- begründete Ausnahmen (manuell, Dokument, spätere Phase): **${due.filter((r) => !coverage.has(r.id) && exceptions.has(r.id)).length}**`,
  `- ohne Nachweis: **${missing.length}**`,
  '',
  '| ID | Phase | Status | Nachweis |',
  '|---|---|---|---|',
];
for (const r of due) {
  const tests = coverage.get(r.id);
  const ex = exceptions.get(r.id);
  const status = tests ? 'Test' : ex ? `Ausnahme (${ex.kind})` : '**FEHLT**';
  const proof = tests ? `${tests.length} Test(s): ${[...new Set(tests.map((t) => t.split(':')[0]))].join(', ')}` : ex ? ex.reason : '';
  lines.push(`| ${r.id} | ${[...r.phases].join('/')} | ${status} | ${proof} |`);
}
lines.push('', '## Weitere getestete Anforderungen (andere Prioritäten oder spätere Phasen)', '');
const extra = [...coverage.keys()].filter((id) => !due.some((r) => r.id === id) && reqs.has(id)).sort();
lines.push(extra.length ? extra.join(', ') : '–', '');
writeFileSync(join(ROOT, 'docs/testing/traceability.md'), lines.join('\n'));

console.log(`Phase ≤ ${phase}: ${due.length} MUST, ${missing.length} ohne Nachweis, ${unknown.length} unbekannte IDs in Tests`);
for (const r of missing) console.log(`  FEHLT ${r.id} (${r.doc}): ${r.text.slice(0, 100)}`);
for (const u of [...new Set(unknown)]) console.log(`  UNBEKANNT ${u}`);
for (const s of staleExceptions) console.log(`  Hinweis: Ausnahme für ${s} ist überflüssig (Test vorhanden)`);
if (check && (missing.length > 0 || unknown.length > 0)) process.exit(1);
