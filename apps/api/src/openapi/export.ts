// Schreibt docs/api/openapi.json (pnpm openapi). Lädt alle Controller, damit die Routen registriert sind.
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../app.module.js';
import { buildOpenApiDocument } from './document.js';

const target = fileURLToPath(new URL('../../../../docs/api/openapi.json', import.meta.url));
writeFileSync(target, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
console.log(`OpenAPI geschrieben: ${target}`);
