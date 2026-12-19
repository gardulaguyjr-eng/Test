#!/usr/bin/env node
// TST-003: Commits nennen die betroffenen Anforderungs-IDs ("Refs: POS-001, SEC-004").
// Aufruf: node scripts/check-commit-refs.mjs <base-ref> [--strict]
// Standard: nur Warnung (Exit 0); --strict lässt den Check fehlschlagen.
import { execFileSync } from 'node:child_process';

const [base = 'origin/main', flag] = process.argv.slice(2);
let log;
try {
  log = execFileSync('git', ['log', '--format=%H%x1f%s%x1f%b%x1e', `${base}..HEAD`], { encoding: 'utf8' });
} catch {
  console.warn(`check-commit-refs: Basis ${base} nicht gefunden – übersprungen`);
  process.exit(0);
}
const missing = [];
for (const entry of log.split('\x1e').map((e) => e.trim()).filter(Boolean)) {
  const [hash, subject, body] = entry.split('\x1f');
  if (/^Merge /.test(subject)) continue;
  if (!/^Refs:\s*[A-Z]{2,5}-\d{3}(\s*,\s*[A-Z]{2,5}-\d{3})*\s*$/m.test(body ?? '')) missing.push(`${hash.slice(0, 8)} ${subject}`);
}
if (missing.length) {
  const msg = `Commits ohne "Refs: <ID>"-Zeile (TST-003):\n${missing.join('\n')}`;
  if (flag === '--strict') {
    console.error(msg);
    process.exit(1);
  }
  console.warn(`::warning::${msg.replace(/\n/g, '%0A')}`);
} else {
  console.log('check-commit-refs: OK');
}
