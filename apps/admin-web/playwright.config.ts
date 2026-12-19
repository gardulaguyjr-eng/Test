import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-End-Tests des Backoffice (TST-005). Startet eine eigene API mit frischer
 * Testdatenbank (Port 4100) und das gebaute Backoffice (Port 3100).
 * Voraussetzung: `pnpm build` und laufende Docker-Dienste (postgres, redis).
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'off',
    locale: 'fr-LU',
    timezoneId: 'Europe/Luxembourg',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 }, hasTouch: true, launchOptions: { executablePath } } },
  ],
  webServer: [
    {
      command: 'pnpm --filter @boho/api e2e:server',
      url: 'http://127.0.0.1:4100/api/v1/health/live',
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      command: 'NEXT_TELEMETRY_DISABLED=1 pnpm exec next start --port 3100 --hostname 127.0.0.1',
      url: 'http://127.0.0.1:3100/fr',
      reuseExistingServer: false,
      timeout: 60_000,
      env: { API_INTERNAL_URL: 'http://127.0.0.1:4100' },
    },
  ],
});
