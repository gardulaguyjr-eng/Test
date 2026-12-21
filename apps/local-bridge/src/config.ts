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
    /** Erstbefüllung aus Datei, bis der Abgleich mit der Cloud (Modul 2.9) läuft */
    BRIDGE_MASTER_DATA_FILE: z.string().min(1).optional(),
  })
  .superRefine((c, ctx) => {
    const needsTls = c.BRIDGE_ENV === 'staging' || c.BRIDGE_ENV === 'production';
    if (needsTls && (!c.BRIDGE_TLS_CERT_FILE || !c.BRIDGE_TLS_KEY_FILE)) ctx.addIssue({ code: 'custom', path: ['BRIDGE_TLS_CERT_FILE'], message: 'TLS ist außerhalb von Entwicklung/Test Pflicht (SEC-003)' });
    if (c.BRIDGE_ENV === 'production' && c.BRIDGE_MASTER_DATA_FILE) ctx.addIssue({ code: 'custom', path: ['BRIDGE_MASTER_DATA_FILE'], message: 'In Produktion kommen Stammdaten nur aus der Cloud' });
  });
export type BridgeConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const r = schema.safeParse(env);
  if (!r.success) throw new ConfigError(`Ungültige Bridge-Konfiguration: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return r.data;
}
