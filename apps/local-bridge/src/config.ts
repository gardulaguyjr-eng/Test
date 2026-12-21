import { z } from 'zod';

export class ConfigError extends Error {}

const schema = z
  .object({
    BRIDGE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    BRIDGE_HOST: z.string().default('0.0.0.0'),
    BRIDGE_PORT: z.coerce.number().int().min(1).max(65_535).default(8443),
    BRIDGE_DB_PATH: z.string().min(1).default('./data/bridge.db'),
    BRIDGE_TENANT_ID: z.uuid(),
    BRIDGE_LOCATION_ID: z.uuid(),
    /** standortspezifisches Zertifikat (SEC-003); außerhalb von Entwicklung/Test Pflicht */
    BRIDGE_TLS_CERT_FILE: z.string().min(1).optional(),
    BRIDGE_TLS_KEY_FILE: z.string().min(1).optional(),
    BRIDGE_RIGHTS_MAX_AGE_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(72),
    BRIDGE_SESSION_IDLE_SECONDS: z.coerce.number().int().min(15).max(3600).default(60),
    /** Erstbefüllung aus Datei (nur Entwicklung/Test/Staging); sonst kommen Stammdaten aus der Cloud */
    BRIDGE_MASTER_DATA_FILE: z.string().min(1).optional(),
    /** Abgleich mit der Cloud (Modul 2.9): Basis-URL der API, z. B. https://api.example.com/api/v1 */
    BRIDGE_CLOUD_URL: z.url().optional(),
    /** Geräte-ID der gekoppelten Bridge und Pfad zu ihrem privaten Ed25519-Schlüssel (PKCS#8-PEM, nie in Git) */
    BRIDGE_DEVICE_ID: z.uuid().optional(),
    BRIDGE_DEVICE_KEY_FILE: z.string().min(1).optional(),
    BRIDGE_SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(300).default(5),
    /** Verzeichnis der gebauten Kassen-App (Modul 2.10); ohne Angabe liefert die Bridge keine Oberfläche aus */
    BRIDGE_POS_DIR: z.string().min(1).optional(),
    /** stündliche, geprüfte Sicherung der lokalen Datenbank (BAK-008); außerhalb von Entwicklung/Test Pflicht */
    BRIDGE_BACKUP_DIR: z.string().min(1).optional(),
    BRIDGE_SNAPSHOT_KEEP: z.coerce.number().int().min(2).max(24 * 30).default(48),
    BRIDGE_SNAPSHOT_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),
    /** Token für GET /lan/v1/metrics (MON-004…007); ohne Angabe ist der Endpunkt abgeschaltet */
    BRIDGE_METRICS_TOKEN: z.string().min(32).optional(),
  })
  .superRefine((c, ctx) => {
    const needsTls = c.BRIDGE_ENV === 'staging' || c.BRIDGE_ENV === 'production';
    if (needsTls && (!c.BRIDGE_TLS_CERT_FILE || !c.BRIDGE_TLS_KEY_FILE)) ctx.addIssue({ code: 'custom', path: ['BRIDGE_TLS_CERT_FILE'], message: 'TLS ist außerhalb von Entwicklung/Test Pflicht (SEC-003)' });
    if (c.BRIDGE_ENV === 'production' && c.BRIDGE_MASTER_DATA_FILE) ctx.addIssue({ code: 'custom', path: ['BRIDGE_MASTER_DATA_FILE'], message: 'In Produktion kommen Stammdaten nur aus der Cloud' });
    const cloud = [c.BRIDGE_CLOUD_URL, c.BRIDGE_DEVICE_ID, c.BRIDGE_DEVICE_KEY_FILE];
    if (cloud.some(Boolean) && !cloud.every(Boolean)) ctx.addIssue({ code: 'custom', path: ['BRIDGE_CLOUD_URL'], message: 'BRIDGE_CLOUD_URL, BRIDGE_DEVICE_ID und BRIDGE_DEVICE_KEY_FILE nur gemeinsam' });
    if (needsTls && !c.BRIDGE_BACKUP_DIR) ctx.addIssue({ code: 'custom', path: ['BRIDGE_BACKUP_DIR'], message: 'Außerhalb von Entwicklung/Test ist die lokale Sicherung Pflicht (BAK-008)' });
    if (needsTls && !c.BRIDGE_CLOUD_URL) ctx.addIssue({ code: 'custom', path: ['BRIDGE_CLOUD_URL'], message: 'Außerhalb von Entwicklung/Test ist der Cloud-Abgleich Pflicht' });
    if (needsTls && c.BRIDGE_CLOUD_URL && !c.BRIDGE_CLOUD_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['BRIDGE_CLOUD_URL'], message: 'Nur HTTPS (SEC-001)' });
  });
export type BridgeConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const r = schema.safeParse(env);
  if (!r.success) throw new ConfigError(`Ungültige Bridge-Konfiguration: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return r.data;
}
