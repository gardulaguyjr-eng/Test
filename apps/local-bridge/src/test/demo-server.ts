/**
 * Demo-Bridge für die Browser-Tests der Kassen-App (TST-051, Modul 2.10) und zum Ausprobieren:
 * fiktives Testrestaurant aus `fixtures.ts`, In-Memory-Datenbank, simulierte Drucker. Die Kopplung
 * bildet die Cloud nach: Code `DEMO-0001` registriert den öffentlichen Schlüssel als Kassengerät.
 * Nur für Entwicklung und Tests; verweigert den Start mit BRIDGE_ENV=staging/production.
 * Start: `pnpm --filter @boho/local-bridge demo` (Port 8443, App aus apps/pos-web/dist).
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { BridgeCore } from '../core/bridge.js';
import { systemClock } from '../core/clock.js';
import { BridgeError } from '../core/errors.js';
import { createBridgeApp } from '../http/app.js';
import { openDatabase } from '../store/database.js';
import { FakePrinters, LOC, TENANT, masterData } from './fixtures.js';

if (process.env.BRIDGE_ENV === 'staging' || process.env.BRIDGE_ENV === 'production') {
  console.error('demo-server ist nur für Entwicklung und Tests');
  process.exit(78);
}
const port = Number(process.env.PORT ?? 8443);
const posDir = resolve(process.env.POS_DIR ?? new URL('../../../pos-web/dist', import.meta.url).pathname);

const db = openDatabase(':memory:');
const printers = new FakePrinters();
const bridge = new BridgeCore({ db, clock: systemClock, tenantId: TENANT, locationId: LOC, transport: printers.transport, sessionIdleSeconds: Number(process.env.SESSION_IDLE_SECONDS ?? 300) });
let md = await masterData({});
md = { ...md, generatedAt: new Date().toISOString() };
bridge.applyMasterData(md);

const { app, close } = await createBridgeApp(bridge, {
  posDir,
  pairing: async (body) => {
    if (body.code !== 'DEMO-0001') throw new BridgeError(400, 'PAIRING_CODE_INVALID');
    const deviceId = randomUUID();
    md = { ...md, version: md.version + 1, generatedAt: new Date().toISOString(), devices: [...md.devices, { id: deviceId, type: 'POS', publicKeyPem: body.publicKeyPem, active: true }] };
    bridge.applyMasterData(md);
    return { deviceId, locationId: LOC };
  },
});
bridge.spooler.start();
await app.listen(port, '127.0.0.1');
process.stdout.write(`${JSON.stringify({ msg: 'BOHO OS Demo-Bridge', port, posDir })}\n`);
const shutdown = async () => {
  await bridge.spooler.stop();
  await close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
