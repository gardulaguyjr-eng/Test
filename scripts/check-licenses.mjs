#!/usr/bin/env node
// Lizenzprüfung aller installierten Abhängigkeiten (Regel 30, ARC-020).
// Erzeugt docs/compliance/licenses.md und schlägt fehl bei Lizenzen außerhalb der Freigabeliste.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './requirements.mjs';

/** Freigegebene, permissive Lizenzen. */
const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'BlueOak-1.0.0', 'Unlicense', 'Apache-2.0 AND MIT', 'MIT and ISC', 'MIT OR Apache-2.0', 'Python-2.0']);

/** Einzeln geprüfte Ausnahmen: Paket → Begründung. Neue Fälle brauchen eine Entscheidung (DECISION_LOG). */
const REVIEWED = {
  '@img/sharp-libvips-linux-x64': 'LGPL-3.0: unveränderte, dynamisch geladene Bibliothek (Bildoptimierung von Next.js); keine Weitergabe von Binärdateien an Dritte.',
  '@img/sharp-libvips-linuxmusl-x64': 'wie oben (musl-Variante).',
  'caniuse-lite': 'CC-BY-4.0: Browserdaten für Build-Werkzeuge; Namensnennung über diese Liste.',
  elkjs: 'EPL-2.0: nur über Prisma Studio (Entwicklungswerkzeug), nicht Teil des Laufzeitcodes.',
  lightningcss: 'MPL-2.0: CSS-Build-Werkzeug (Tailwind); unverändert verwendet.',
  'lightningcss-linux-x64-gnu': 'MPL-2.0: wie oben.',
  'lightningcss-linux-x64-musl': 'MPL-2.0: wie oben.',
  sentry: 'FSL-1.1-Apache-2.0: Sentry-CLI über @sentry/node (bundler-plugins), von uns nicht aufgerufen; Nutzung als Kunde erlaubt, wird nach 2 Jahren Apache-2.0.',
};

const raw = execFileSync('pnpm', ['licenses', 'list', '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const byLicense = JSON.parse(raw);
const pkgs = new Map();
for (const [license, list] of Object.entries(byLicense)) {
  for (const p of list) pkgs.set(p.name, { license, versions: p.versions, homepage: p.homepage ?? '' });
}

const violations = [];
for (const [name, p] of pkgs) {
  if (!ALLOWED.has(p.license) && !REVIEWED[name]) violations.push(`${name}@${p.versions.join(',')}: ${p.license}`);
}

// Direkte Abhängigkeiten aller Workspace-Pakete
const direct = new Map();
for (const group of ['apps', 'packages']) {
  for (const d of readdirSync(join(ROOT, group))) {
    const pj = join(ROOT, group, d, 'package.json');
    if (!existsSync(pj)) continue;
    const j = JSON.parse(readFileSync(pj, 'utf8'));
    for (const [kind, deps] of [['Laufzeit', j.dependencies], ['Entwicklung', j.devDependencies]]) {
      for (const [n, v] of Object.entries(deps ?? {})) {
        if (String(v).startsWith('workspace:')) continue;
        const e = direct.get(n) ?? { range: v, kind: new Set(), users: new Set() };
        e.kind.add(kind);
        e.users.add(j.name);
        direct.set(n, e);
      }
    }
  }
}
for (const [n, v] of Object.entries(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).devDependencies ?? {})) {
  direct.set(n, { range: v, kind: new Set(['Entwicklung']), users: new Set(['(root)']) });
}

const counts = Object.entries(byLicense).map(([l, list]) => [l, list.length]).sort((a, b) => b[1] - a[1]);
const out = [
  '# Lizenzen der Abhängigkeiten',
  '',
  'Automatisch erzeugt von `node scripts/check-licenses.mjs` (Regel 30, ARC-020). Nicht von Hand bearbeiten.',
  'Die Pflegeprüfung (aktive Wartung) ist in `docs/compliance/dependency-review.md` dokumentiert.',
  '',
  `## Übersicht (${pkgs.size} Pakete inkl. transitiver)`,
  '',
  '| Lizenz | Anzahl |',
  '|---|---|',
  ...counts.map(([l, c]) => `| ${l} | ${c} |`),
  '',
  '## Direkte Abhängigkeiten',
  '',
  '| Paket | Version | Lizenz | Art | verwendet in |',
  '|---|---|---|---|---|',
  ...[...direct.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([n, e]) => `| ${n} | ${pkgs.get(n)?.versions.join(', ') ?? e.range} | ${pkgs.get(n)?.license ?? '?'} | ${[...e.kind].join(', ')} | ${[...e.users].join(', ')} |`),
  '',
  '## Einzeln geprüfte Lizenzen (nicht auf der Freigabeliste)',
  '',
  '| Paket | Lizenz | Begründung |',
  '|---|---|---|',
  ...Object.entries(REVIEWED).filter(([n]) => pkgs.has(n)).map(([n, why]) => `| ${n} | ${pkgs.get(n).license} | ${why} |`),
  '',
  `Freigegebene Lizenzen: ${[...ALLOWED].join(', ')}.`,
  '',
];
writeFileSync(join(ROOT, 'docs/compliance/licenses.md'), out.join('\n'));
if (violations.length) {
  console.error('Nicht freigegebene Lizenzen:\n' + violations.join('\n'));
  process.exit(1);
}
console.log(`check-licenses: OK (${pkgs.size} Pakete, ${direct.size} direkt)`);
