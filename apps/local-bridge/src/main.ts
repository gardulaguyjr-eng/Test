import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { sendToPrinter } from '@boho/printing/node';
import { BridgeCore } from './core/bridge.js';
import { systemClock } from './core/clock.js';
import { ConfigError, loadConfig } from './config.js';
import { createBridgeApp } from './http/app.js';
import { SnapshotService } from './ops/snapshots.js';
import { openDatabase } from './store/database.js';
import { CloudClient } from './sync/cloud-client.js';
import { CloudSync } from './sync/cloud-sync.js';
import { CardCoordinator } from './core/card.js';
import { VoucherCoordinator } from './core/voucher.js';
import { DepositCoordinator } from './core/deposit.js';
import { createPairingHandler } from './sync/pairing.js';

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
    deviceId: config.BRIDGE_DEVICE_ID ?? null,
  });
  if (config.BRIDGE_MASTER_DATA_FILE && !bridge.masterData) bridge.applyMasterData(JSON.parse(readFileSync(config.BRIDGE_MASTER_DATA_FILE, 'utf8')));
  const tls = config.BRIDGE_TLS_CERT_FILE && config.BRIDGE_TLS_KEY_FILE ? { cert: readFileSync(config.BRIDGE_TLS_CERT_FILE), key: readFileSync(config.BRIDGE_TLS_KEY_FILE) } : undefined;
  const log = (e: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(e)}\n`);
  const cloud =
    config.BRIDGE_CLOUD_URL && config.BRIDGE_DEVICE_ID && config.BRIDGE_DEVICE_KEY_FILE
      ? new CloudClient({ baseUrl: config.BRIDGE_CLOUD_URL, deviceId: config.BRIDGE_DEVICE_ID, privateKeyPem: readFileSync(config.BRIDGE_DEVICE_KEY_FILE, 'utf8') })
      : null;
  const sync = cloud
    ? new CloudSync({ bridge, clock: systemClock, cloud, appVersion: process.env.npm_package_version ?? null, intervalMs: config.BRIDGE_SYNC_INTERVAL_SECONDS * 1000, log })
    : null;
  const card = cloud ? new CardCoordinator({ bridge, cloud, log }) : null;
  const voucher = cloud ? new VoucherCoordinator({ bridge, cloud, log }) : null;
  const deposit = cloud ? new DepositCoordinator({ bridge, cloud, log }) : null;
  const pairing = cloud && sync ? createPairingHandler({ pairDevice: (b) => cloud.pairDevice(b), refresh: () => sync.runOnce(), locationId: config.BRIDGE_LOCATION_ID }) : null;
  const snapshots = config.BRIDGE_BACKUP_DIR ? new SnapshotService({ db, dir: config.BRIDGE_BACKUP_DIR, clock: systemClock, keep: config.BRIDGE_SNAPSHOT_KEEP, log }) : null;
  const { app, close } = await createBridgeApp(bridge, { https: tls, posDir: config.BRIDGE_POS_DIR, pairing, snapshots, card, voucher, deposit, metricsToken: config.BRIDGE_METRICS_TOKEN ?? null });
  bridge.spooler.start();
  sync?.start();
  card?.start();
  voucher?.start();
  deposit?.start();
  // erste Sicherung gleich beim Start (Selbstprüfung verlangt eine höchstens 2 h alte), danach im Intervall (BAK-008)
  await snapshots?.run().catch(() => undefined);
  snapshots?.start(config.BRIDGE_SNAPSHOT_INTERVAL_MINUTES * 60_000);
  await app.listen(config.BRIDGE_PORT, config.BRIDGE_HOST);
  process.stdout.write(`${JSON.stringify({ msg: 'BOHO OS Bridge gestartet', port: config.BRIDGE_PORT, tls: Boolean(tls), env: config.BRIDGE_ENV, provisioned: bridge.masterData !== null, cloudSync: sync !== null })}\n`);
  const shutdown = async () => {
    // geordnetes Herunterfahren (OFF-017): laufende Druckversuche abwarten, Datenbank schließen
    await sync?.stop();
    card?.stop();
    voucher?.stop();
    deposit?.stop();
    await snapshots?.stop();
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
