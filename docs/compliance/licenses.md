# Lizenzen der Abhängigkeiten

Automatisch erzeugt von `node scripts/check-licenses.mjs` (Regel 30, ARC-020). Nicht von Hand bearbeiten.
Die Pflegeprüfung (aktive Wartung) ist in `docs/compliance/dependency-review.md` dokumentiert.

## Übersicht (554 Pakete inkl. transitiver)

| Lizenz | Anzahl |
|---|---|
| MIT | 430 |
| Apache-2.0 | 59 |
| ISC | 32 |
| BlueOak-1.0.0 | 7 |
| BSD-3-Clause | 6 |
| BSD-2-Clause | 6 |
| MPL-2.0 | 3 |
| LGPL-3.0-or-later | 2 |
| Apache-2.0 AND MIT | 2 |
| Unlicense | 2 |
| MIT and ISC | 1 |
| CC-BY-4.0 | 1 |
| EPL-2.0 | 1 |
| FSL-1.1-Apache-2.0 | 1 |
| 0BSD | 1 |

## Direkte Abhängigkeiten

| Paket | Version | Lizenz | Art | verwendet in |
|---|---|---|---|---|
| @asteasolutions/zod-to-openapi | 9.3.0 | MIT | Laufzeit | @boho/api |
| @eslint/js | 10.0.1 | MIT | Entwicklung | (root) |
| @nestjs/common | 12.7.3 | MIT | Laufzeit | @boho/api, @boho/local-bridge |
| @nestjs/core | 12.7.3 | MIT | Laufzeit | @boho/api, @boho/local-bridge |
| @nestjs/platform-express | 12.7.3 | MIT | Laufzeit | @boho/api, @boho/local-bridge |
| @nestjs/testing | 12.7.3 | MIT | Entwicklung | @boho/api, @boho/local-bridge |
| @node-rs/argon2 | 2.2.2 | MIT | Laufzeit | @boho/auth |
| @playwright/test | 1.66.1 | Apache-2.0 | Entwicklung | @boho/admin-web, @boho/pos-web |
| @prisma/adapter-pg | 7.10.1 | Apache-2.0 | Laufzeit | @boho/database |
| @prisma/client | 7.10.1 | Apache-2.0 | Laufzeit | @boho/database |
| @sentry/node | 11.28.0 | MIT | Laufzeit | @boho/api |
| @swc/core | 1.16.31 | Apache-2.0 | Entwicklung | @boho/api, @boho/local-bridge |
| @tailwindcss/postcss | 4.3.5 | MIT | Entwicklung | @boho/admin-web |
| @tailwindcss/vite | 4.3.5 | MIT | Entwicklung | @boho/pos-web |
| @types/better-sqlite3 | 9.6.0 | MIT | Entwicklung | @boho/local-bridge |
| @types/express | 5.0.6 | MIT | Entwicklung | @boho/api, @boho/local-bridge |
| @types/node | 22.19.3 | MIT | Entwicklung | (root) |
| @types/papaparse | 5.5.3 | MIT | Entwicklung | @boho/api |
| @types/pdfkit | 0.17.7 | MIT | Entwicklung | @boho/printing |
| @types/pg | 8.23.1 | MIT | Entwicklung | @boho/database |
| @types/react | 19.3.4 | MIT | Entwicklung | @boho/admin-web, @boho/pos-web |
| @types/react-dom | 19.3.0 | MIT | Entwicklung | @boho/admin-web, @boho/pos-web |
| @types/supertest | 7.2.1 | MIT | Entwicklung | @boho/api, @boho/local-bridge |
| @types/ws | 8.18.2 | MIT | Entwicklung | @boho/local-bridge |
| @vitejs/plugin-react | 6.3.1 | MIT | Entwicklung | @boho/pos-web |
| @vitest/coverage-v8 | 5.1.2 | MIT | Entwicklung | (root) |
| better-sqlite3 | 13.2.0 | MIT | Laufzeit | @boho/local-bridge |
| bullmq | 5.81.6 | MIT | Laufzeit | @boho/api |
| cookie | 0.7.2, 2.0.2 | MIT | Laufzeit | @boho/api |
| eslint | 10.17.0 | MIT | Entwicklung | (root) |
| express | 5.3.0 | MIT | Laufzeit | @boho/api, @boho/local-bridge |
| helmet | 9.0.0 | MIT | Laufzeit | @boho/api |
| ioredis | 5.11.1 | MIT | Laufzeit | @boho/api |
| jose | 6.3.1 | MIT | Laufzeit | @boho/auth, @boho/test-utils |
| next | 16.5.3 | MIT | Laufzeit | @boho/admin-web |
| papaparse | 5.7.2 | MIT | Laufzeit | @boho/api |
| pdfkit | 0.21.0 | MIT | Laufzeit | @boho/printing |
| pg | 8.23.1 | MIT | Laufzeit | @boho/database |
| pino | 10.4.0 | MIT | Laufzeit | @boho/api |
| pino-http | 11.0.0 | MIT | Laufzeit | @boho/api |
| prisma | 7.10.1 | Apache-2.0 | Laufzeit | @boho/database |
| react | 19.3.1 | MIT | Laufzeit | @boho/admin-web, @boho/pos-web |
| react-dom | 19.3.1 | MIT | Laufzeit | @boho/admin-web, @boho/pos-web |
| read-excel-file | 9.3.30 | MIT | Laufzeit | @boho/api |
| reflect-metadata | 0.2.2 | Apache-2.0 | Laufzeit | @boho/api, @boho/local-bridge |
| rxjs | 7.8.2 | Apache-2.0 | Laufzeit | @boho/api, @boho/local-bridge |
| supertest | 7.3.2 | MIT | Entwicklung | @boho/api, @boho/local-bridge |
| tailwindcss | 4.3.5 | MIT | Entwicklung | @boho/admin-web, @boho/pos-web |
| tsx | 4.23.16 | MIT | Entwicklung | (root) |
| turbo | 2.11.17 | MIT | Entwicklung | (root) |
| typescript | 5.9.3 | Apache-2.0 | Entwicklung | (root) |
| typescript-eslint | 8.76.0 | MIT | Entwicklung | (root) |
| unplugin-swc | 1.6.0 | MIT | Entwicklung | @boho/api, @boho/local-bridge |
| vite | 8.4.4 | MIT | Entwicklung | (root) |
| vitest | 5.1.2 | MIT | Entwicklung | (root) |
| write-excel-file | 4.1.21 | MIT | Laufzeit | @boho/api |
| ws | 8.23.4 | MIT | Laufzeit | @boho/local-bridge |
| zod | 4.6.7 | MIT | Laufzeit | @boho/api, @boho/local-bridge, @boho/validation |

## Einzeln geprüfte Lizenzen (nicht auf der Freigabeliste)

| Paket | Lizenz | Begründung |
|---|---|---|
| @img/sharp-libvips-linux-x64 | LGPL-3.0-or-later | LGPL-3.0: unveränderte, dynamisch geladene Bibliothek (Bildoptimierung von Next.js); keine Weitergabe von Binärdateien an Dritte. |
| @img/sharp-libvips-linuxmusl-x64 | LGPL-3.0-or-later | wie oben (musl-Variante). |
| caniuse-lite | CC-BY-4.0 | CC-BY-4.0: Browserdaten für Build-Werkzeuge; Namensnennung über diese Liste. |
| elkjs | EPL-2.0 | EPL-2.0: nur über Prisma Studio (Entwicklungswerkzeug), nicht Teil des Laufzeitcodes. |
| lightningcss | MPL-2.0 | MPL-2.0: CSS-Build-Werkzeug (Tailwind); unverändert verwendet. |
| lightningcss-linux-x64-gnu | MPL-2.0 | MPL-2.0: wie oben. |
| lightningcss-linux-x64-musl | MPL-2.0 | MPL-2.0: wie oben. |
| sentry | FSL-1.1-Apache-2.0 | FSL-1.1-Apache-2.0: Sentry-CLI über @sentry/node (bundler-plugins), von uns nicht aufgerufen; Nutzung als Kunde erlaubt, wird nach 2 Jahren Apache-2.0. |

Freigegebene Lizenzen: MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, Unlicense, Apache-2.0 AND MIT, MIT and ISC, MIT OR Apache-2.0, Python-2.0.
