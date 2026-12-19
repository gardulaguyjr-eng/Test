#!/usr/bin/env node
// Abnahme-Suite je Phase (TST-050): pnpm test:acceptance --phase 1
// Führt alle automatisierten Prüfungen der Phase aus; die manuellen Schritte stehen in
// docs/testing/PHASE<N>_ACCEPTANCE.md. Voraussetzung: .env (pnpm setup:env) und laufende Docker-Dienste.
import { spawnSync } from 'node:child_process';
import { ROOT } from './requirements.mjs';

const args = process.argv.slice(2);
const phase = Number(args[args.indexOf('--phase') + 1]);
const SUITES = {
  1: [
    ['Lint', 'pnpm', ['lint']],
    ['Typprüfung', 'pnpm', ['typecheck']],
    ['Übersetzungen', 'pnpm', ['check:i18n']],
    ['Unit-Tests', 'pnpm', ['test:unit']],
    ['Integrationstests (PostgreSQL, Redis)', 'pnpm', ['test:integration']],
    ['Build', 'pnpm', ['build']],
    ['End-to-End (Playwright)', 'pnpm', ['--filter', '@boho/admin-web', 'test:e2e']],
    ['Rückverfolgbarkeit', 'node', ['scripts/traceability.mjs', '--phase', '1', '--check']],
    ['Lizenzen', 'pnpm', ['check:licenses']],
  ],
};
if (!SUITES[phase]) {
  console.error(`Keine Abnahme-Suite für Phase ${Number.isNaN(phase) ? '?' : phase} (vorhanden: ${Object.keys(SUITES).join(', ')}).`);
  process.exit(2);
}
const results = [];
for (const [name, cmd, cmdArgs] of SUITES[phase]) {
  console.log(`\n=== ${name} ===`);
  const started = Date.now();
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1' } });
  results.push({ name, ok: r.status === 0, seconds: Math.round((Date.now() - started) / 1000) });
  if (r.status !== 0) break;
}
console.log(`\nAbnahme Phase ${phase}:`);
for (const r of results) console.log(`  ${r.ok ? 'OK    ' : 'FEHLER'} ${r.name} (${r.seconds} s)`);
const ok = results.length === SUITES[phase].length && results.every((r) => r.ok);
console.log(ok ? '\nAlle automatisierten Abnahmetests bestanden. Manuelle Schritte: docs/testing/PHASE1_ACCEPTANCE.md' : '\nAbnahme NICHT bestanden.');
process.exit(ok ? 0 : 1);
