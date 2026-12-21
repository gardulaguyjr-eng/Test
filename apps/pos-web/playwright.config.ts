import { defineConfig, devices } from '@playwright/test';

/**
 * Browser-Tests der Kassen-App (TST-051). Startet die Demo-Bridge (fiktives Testrestaurant,
 * In-Memory-Datenbank, simulierte Drucker) mit der gebauten App auf Port 18450.
 * Voraussetzung: `pnpm --filter @boho/pos-web build`.
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
const PORT = 18450;
/** Bon-Ordner der Demo-Bridge (gedruckte Bons als Text, Schalter „Drucker aus“) */
export const PRINT_DIR = new URL('./test-results/bons', import.meta.url).pathname;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off', locale: 'fr-LU', timezoneId: 'Europe/Luxembourg' },
  projects: [{ name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true, launchOptions: { executablePath } } }],
  webServer: {
    command: 'pnpm --filter @boho/local-bridge demo',
    url: `http://127.0.0.1:${PORT}/lan/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    env: { PORT: String(PORT), POS_DIR: new URL('./dist', import.meta.url).pathname, SESSION_IDLE_SECONDS: '300', DEMO_PRINT_DIR: PRINT_DIR },
  },
});
