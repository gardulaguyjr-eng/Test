// Gemeinsame ESLint-Konfiguration (Flat Config) für alle Pakete (ARC-001, TST-001).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/.next/**', '**/node_modules/**', '**/generated/**', '**/coverage/**', '**/test-results/**', '**/playwright-report/**', '**/next-env.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', fetch: 'readonly', document: 'readonly' },
    },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports', disallowTypeAnnotations: false }],
      // Geldbeträge nie als Fließkomma (DB-005): parseFloat ist im Code verboten
      'no-restricted-globals': ['error', { name: 'parseFloat', message: 'Geldbeträge als Cent-Integer verarbeiten (DB-005).' }],
      'no-restricted-properties': ['error', { object: 'Number', property: 'parseFloat', message: 'Geldbeträge als Cent-Integer verarbeiten (DB-005).' }],
    },
  },
  {
    // Kommandozeilen-Skripte und Seed dürfen auf die Konsole schreiben
    files: ['scripts/**', 'packages/database/src/seed/**', 'apps/api/src/openapi/export.ts', 'infrastructure/**'],
    rules: { 'no-console': 'off' },
  },
  {
    // Decorator-basierte DI in NestJS benötigt Werte-Importe der injizierten Klassen
    files: ['apps/api/src/**'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
);
