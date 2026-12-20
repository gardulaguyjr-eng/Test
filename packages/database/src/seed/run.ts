// Aufruf: pnpm db:seed  (liest .env im Repository-Wurzelverzeichnis über die Umgebung)
import { buildDatabaseUrl, createPrismaClient } from '../client.js';
import { seedDemo } from './seed.js';

const env = process.env.APP_ENV ?? 'development';
if (env !== 'development' && env !== 'test') {
  console.error(`Seed verweigert: APP_ENV=${env}. Demo-Daten nur in development/test (OPS-011).`);
  process.exit(1);
}
const password = process.env.SEED_DEFAULT_PASSWORD;
if (!password || password.length < 12) {
  console.error('SEED_DEFAULT_PASSWORD fehlt oder ist kürzer als 12 Zeichen (pnpm setup:env).');
  process.exit(1);
}

const system = createPrismaClient(buildDatabaseUrl('system'), { max: 2 });
const app = createPrismaClient(buildDatabaseUrl('app'), { max: 2 });
try {
  const res = await seedDemo(system, { app, password, log: (l) => console.log(l) });
  const pins = Object.entries(res.pins);
  if (pins.length > 0) {
    console.log('\nPOS-PINs der Demo-Mitarbeiter (nur jetzt sichtbar, gespeichert ist nur der Hash):');
    for (const [who, pin] of pins) console.log(`  ${who}: ${pin}`);
  }
  console.log('\nPasswort aller Demo-Konten: Wert von SEED_DEFAULT_PASSWORD in .env');
} finally {
  await system.$disconnect();
  await app.$disconnect();
}
