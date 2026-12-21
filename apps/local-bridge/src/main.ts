import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { sendToPrinter } from '@boho/printing/node';
import { BridgeCore } from './core/bridge.js';
import { systemClock } from './core/clock.js';
import { ConfigError, loadConfig } from './config.js';
import { createBridgeApp } from './http/app.js';
import { openDatabase } from './store/database.js';

try {
  const config = loadConfig();
  if (config.BRIDGE_DB_PATH !== ':memory:') mkdirSync(dirname(config.BRIDGE_DB_PATH), { recursive: true });
  const db = openDatabase(config.BRIDGE_DB_PATH);
  const bridge = new BridgeCore({
    db,
    clock: systemClock,
    tenantId: config.BRIDGE_TENANT_ID,
    locationId: config.BRIDGE_LOCATION_ID,
    transport: (data, printer) => sendToPrinter(data, { host: printer.host, port: printer.port, statusQuery: printer.statusQuery }),
    rightsMaxAgeHours: config.BRIDGE_RIGHTS_MAX_AGE_HOURS,
    sessionIdleSeconds: config.BRIDGE_SESSION_IDLE_SECONDS,
  });
  if (config.BRIDGE_MASTER_DATA_FILE && !bridge.masterData) bridge.applyMasterData(JSON.parse(readFileSync(config.BRIDGE_MASTER_DATA_FILE, 'utf8')));
  const tls = config.BRIDGE_TLS_CERT_FILE && config.BRIDGE_TLS_KEY_FILE ? { cert: readFileSync(config.BRIDGE_TLS_CERT_FILE), key: readFileSync(config.BRIDGE_TLS_KEY_FILE) } : undefined;
  const { app, close } = await createBridgeApp(bridge, tls);
  bridge.spooler.start();
  await app.listen(config.BRIDGE_PORT, config.BRIDGE_HOST);
  process.stdout.write(`${JSON.stringify({ msg: 'BOHO OS Bridge gestartet', port: config.BRIDGE_PORT, tls: Boolean(tls), env: config.BRIDGE_ENV, provisioned: bridge.masterData !== null })}\n`);
  const shutdown = async () => {
    // geordnetes Herunterfahren (OFF-017): laufende Druckversuche abwarten, Datenbank schließen
    await bridge.spooler.stop();
    await close();
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(e.message);
    process.exit(78);
  }
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : 'startup failed');
  process.exit(1);
}
