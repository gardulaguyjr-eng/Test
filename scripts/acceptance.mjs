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
  2: [
    ['Lint', 'pnpm', ['lint']],
    ['Typprüfung', 'pnpm', ['typecheck']],
    ['Übersetzungen', 'pnpm', ['check:i18n']],
    ['Unit-Tests', 'pnpm', ['test:unit']],
    ['Migrationen', 'pnpm', ['db:migrate']],
    ['Integrationstests inkl. Gesamttest Bridge ↔ Cloud (PostgreSQL, Redis)', 'pnpm', ['test:integration']],
    ['Build', 'pnpm', ['build']],
    ['End-to-End Backoffice und Kassen-App (Playwright)', 'pnpm', ['test:e2e']],
    ['Skripte der Bridge-Installation und -Updates', 'bash', ['infrastructure/bridge/test/scripts.test.sh']],
    // zusätzliche Build-Optionen, z. B. hinter einem Proxy: BOHO_DOCKER_BUILD_FLAGS="--network host --secret id=extra_ca,src=/pfad/ca.crt"
    ['Bridge-Image bauen', 'docker', ['build', ...(process.env.BOHO_DOCKER_BUILD_FLAGS ?? '').split(' ').filter(Boolean), '-f', 'infrastructure/docker/bridge.Dockerfile', '-t', 'boho-os-bridge:acceptance', '.']],
    ['Rauchtest Bridge-Image', 'bash', ['infrastructure/bridge/test/image-smoke.sh', 'boho-os-bridge:acceptance']],
    ['Rückverfolgbarkeit', 'node', ['scripts/traceability.mjs', '--phase', '2', '--check']],
    ['Lizenzen', 'pnpm', ['check:licenses']],
    ['Abhängigkeits-Scan', 'pnpm', ['audit', '--prod', '--audit-level', 'high']],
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
console.log(ok ? `\nAlle automatisierten Abnahmetests bestanden. Manuelle Schritte: docs/testing/PHASE${phase}_ACCEPTANCE.md` : '\nAbnahme NICHT bestanden.');
process.exit(ok ? 0 : 1);
