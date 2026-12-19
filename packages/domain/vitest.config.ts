import { defineConfig, mergeConfig } from 'vitest/config';
import { sharedTestConfig } from '../../vitest.shared.js';

// TST-004: Mindestabdeckung für die gemeinsame Domänenlogik; `pnpm test:unit -- --coverage` erzwingt sie.
export default mergeConfig(
  defineConfig(sharedTestConfig()),
  defineConfig({
    test: {
      coverage: {
        provider: 'v8',
        include: ['src/**/*.ts'],
        exclude: ['src/**/*.test.ts', 'src/index.ts'],
        thresholds: { branches: 90, lines: 90, functions: 90, statements: 90 },
      },
    },
  }),
);
