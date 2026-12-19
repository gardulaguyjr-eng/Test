import type { UserConfig } from 'vitest/config';
import { defaultClientConditions, defaultServerConditions } from 'vite';

/** Gemeinsame Vitest-Konfiguration: Workspace-Pakete werden über die "source"-Condition direkt aus src geladen. */
export interface SharedTestOverrides {
  include?: string[];
  setupFiles?: string[];
  globalSetup?: string[];
  testTimeout?: number;
  fileParallelism?: boolean;
}

/** Unit-Tests: *.test.ts ohne *.int.test.ts. */
export function sharedTestConfig(overrides: SharedTestOverrides = {}): UserConfig {
  // Workspace-Pakete (nicht in node_modules) werden inline geladen und über "source" aus src aufgelöst;
  // Abhängigkeiten aus node_modules lädt Node selbst mit seinen Standard-Conditions.
  return {
    resolve: { conditions: ['source', ...defaultClientConditions] },
    ssr: { resolve: { conditions: ['source', ...defaultServerConditions] } },
    test: {
      include: overrides.include ?? ['src/**/*.test.ts'],
      exclude: overrides.include ? ['**/node_modules/**'] : ['**/node_modules/**', '**/*.int.test.ts'],
      fileParallelism: overrides.fileParallelism ?? true,
      setupFiles: overrides.setupFiles ?? [],
      globalSetup: overrides.globalSetup ?? [],
      testTimeout: overrides.testTimeout ?? 20_000,
      hookTimeout: 60_000,
      pool: 'forks',
    },
  };
}

/**
 * Integrationstests gegen echtes PostgreSQL und Redis (TST-005): *.int.test.ts, nacheinander.
 * Lädt lokal die .env aus dem Repository-Wurzelverzeichnis (CI setzt Variablen direkt).
 */
export function integrationTestConfig(overrides: SharedTestOverrides = {}): UserConfig {
  return sharedTestConfig({
    include: ['src/**/*.int.test.ts'],
    setupFiles: [new URL('./scripts/vitest-load-env.ts', import.meta.url).pathname, ...(overrides.setupFiles ?? [])],
    globalSetup: overrides.globalSetup,
    testTimeout: overrides.testTimeout ?? 30_000,
    fileParallelism: false,
  });
}
