import { createApp } from './bootstrap.js';
import { ConfigError, loadConfig } from './config.js';
import { createLogger } from './logger.js';

try {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const app = await createApp({ config, logger });
  await app.listen(config.API_PORT, '0.0.0.0');
  logger.info({ port: config.API_PORT, env: config.APP_ENV }, 'BOHO OS API gestartet');
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(e.message);
    process.exit(78);
  }
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : 'startup failed');
  process.exit(1);
}
