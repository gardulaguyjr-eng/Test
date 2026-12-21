/** Schreibt die fiktiven Test-Stammdaten als JSON (Rauchtest des Bridge-Images, TST-052). Nur Testdaten. */
import { writeFileSync } from 'node:fs';
import { masterData } from './fixtures.js';

const target = process.argv[2];
if (!target) throw new Error('Zieldatei fehlt');
writeFileSync(target, JSON.stringify(await masterData({})), { mode: 0o644 });
