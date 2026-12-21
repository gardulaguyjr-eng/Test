#!/usr/bin/env node
// Erzeugt eine lokale .env mit zufälligen Geheimnissen (SEC-008, OPS-010).
// Im Repository stehen keine Passwörter; .env ist in .gitignore.
// Aufruf: pnpm setup:env [--force] [--file=pfad]
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const force = args.includes('--force');
const file = (args.find((a) => a.startsWith('--file=')) ?? '--file=.env').slice(7);

if (existsSync(file) && !force) {
  console.log(`${file} existiert bereits – unverändert (mit --force neu erzeugen).`);
  process.exit(0);
}

const pw = () => randomBytes(24).toString('base64url');
const key32 = () => randomBytes(32).toString('base64');
const values = {
  POSTGRES_PASSWORD: pw(),
  BOHO_OWNER_PASSWORD: pw(),
  BOHO_APP_PASSWORD: pw(),
  BOHO_SYSTEM_PASSWORD: pw(),
  BOHO_REPORT_PASSWORD: pw(),
  REDIS_PASSWORD: pw(),
  JWT_SECRET: randomBytes(48).toString('base64url'),
  FIELD_ENCRYPTION_KEYS: `v1:${key32()}`,
  VOUCHER_CODE_HASH_KEY: randomBytes(32).toString('base64url'),
  PAYMENT_SIMULATOR_WEBHOOK_SECRET: randomBytes(32).toString('base64url'),
  SEED_DEFAULT_PASSWORD: `Demo-${pw()}`,
};

const template = readFileSync('.env.example', 'utf8');
const out = template
  .split('\n')
  .map((line) => {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m) return line;
    const [, key] = m;
    return key in values ? `${key}=${values[key]}` : line;
  })
  .join('\n');
writeFileSync(file, out, { mode: 0o600 });
console.log(`${file} erzeugt. Seed-Passwort für Demo-Konten steht dort unter SEED_DEFAULT_PASSWORD.`);
