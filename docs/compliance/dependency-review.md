# Pflegeprüfung der direkten Abhängigkeiten

Regel 29 / ARC-020: Es werden nur aktiv gepflegte Bibliotheken verwendet. Stand: 2026-12-19 (Abfrage der npm-Registry).
Kriterium: Veröffentlichung oder Pflege (Registry-Änderung) innerhalb der letzten 12 Monate, oder begründete Ausnahme.
Lizenzen: siehe `licenses.md`. Erneute Prüfung bei jeder Phase-Abnahme und vor Aufnahme neuer Pakete.

| Paket | verwendet | neueste Version (Datum) | letzte Registry-Änderung | Bewertung |
|---|---|---|---|---|
| @asteasolutions/zod-to-openapi | 9.3.0 | 9.3.0 (2026-12-15) | 2026-12-15 | gepflegt |
| @eslint/js | 10.0.1 | 10.0.1 (2026-02-06) | 2026-07-10 | gepflegt |
| @nestjs/common | 12.7.3 | 12.7.3 (2026-12-18) | 2026-12-18 | gepflegt |
| @nestjs/core | 12.7.3 | 12.7.3 (2026-12-18) | 2026-12-18 | gepflegt |
| @nestjs/platform-express | 12.7.3 | 12.7.3 (2026-12-18) | 2026-12-18 | gepflegt |
| @nestjs/testing | 12.7.3 | 12.7.3 (2026-12-18) | 2026-12-18 | gepflegt |
| @node-rs/argon2 | 2.2.2 | 2.2.2 (2026-10-06) | 2026-10-06 | gepflegt |
| @playwright/test | 1.66.1 | 1.66.1 (2026-12-17) | 2026-12-19 | gepflegt |
| @prisma/adapter-pg | 7.10.1 | 7.10.1 (2026-10-15) | 2026-12-10 | gepflegt |
| @prisma/client | 7.10.1 | 7.10.1 (2026-10-15) | 2026-12-10 | gepflegt |
| @sentry/node | 11.28.0 | 11.28.0 (2026-12-17) | 2026-12-17 | gepflegt |
| @swc/core | 1.16.31 | 1.16.31 (2026-12-15) | 2026-12-15 | gepflegt |
| @tailwindcss/postcss | 4.3.5 | 4.3.5 (2026-11-06) | 2026-12-09 | gepflegt |
| @types/express | 5.0.6 | 5.0.6 (2025-12-01) | 2026-10-04 | gepflegt |
| @types/node | 22.19.3 | 26.6.12 (2026-12-10) | 2026-12-10 | gepflegt – Verwendet 22.x passend zur Node-Version 22 LTS. |
| @types/pg | 8.23.1 | 8.23.1 (2026-08-17) | 2026-10-04 | gepflegt |
| @types/react | 19.3.4 | 19.3.4 (2026-12-14) | 2026-12-14 | gepflegt |
| @types/react-dom | 19.3.0 | 19.3.0 (2026-09-09) | 2026-10-04 | gepflegt |
| @types/supertest | 7.2.1 | 7.2.1 (2026-07-14) | 2026-10-04 | gepflegt – Typdefinitionen (DefinitelyTyped), nur Tests. |
| @vitest/coverage-v8 | 5.1.2 | 5.1.2 (2026-11-25) | 2026-12-16 | gepflegt |
| bullmq | 5.81.6 | 6.9.0 (2026-12-19) | 2026-12-19 | gepflegt – Verwendet 5.x; Wechsel auf 6.x in einer späteren Phase nach Prüfung der Änderungen. |
| cookie | 0.7.2, 2.0.2 | 2.0.2 (2026-11-05) | 2026-11-05 | gepflegt |
| eslint | 10.17.0 | 10.17.0 (2026-12-11) | 2026-12-11 | gepflegt |
| express | 5.3.0 | 5.3.0 (2026-10-09) | 2026-11-07 | gepflegt |
| helmet | 9.0.0 | 9.0.0 (2026-12-09) | 2026-12-09 | gepflegt |
| ioredis | 5.11.1 | 6.2.0 (2026-12-14) | 2026-12-18 | gepflegt – Verwendet 5.x; Wechsel auf 6.x in einer späteren Phase nach Prüfung der Änderungen. |
| jose | 6.3.1 | 6.3.1 (2026-12-08) | 2026-12-08 | gepflegt |
| next | 16.5.3 | 16.5.3 (2026-12-17) | 2026-12-18 | gepflegt |
| pg | 8.23.1 | 8.23.1 (2026-09-30) | 2026-09-30 | gepflegt |
| pino | 10.4.0 | 10.4.0 (2026-10-02) | 2026-10-02 | gepflegt |
| pino-http | 11.0.0 | 11.0.0 (2025-10-04) | 2026-08-15 | gepflegt – Letzte Hauptversion 2025-10; Paket der pino-Organisation, regelmäßig gepflegt. |
| prisma | 7.10.1 | 8.0.0-rc.45 (2026-12-17) | 2026-12-18 | gepflegt – Verwendet 7.10.1 (stabil); 8.0 ist nur als Release Candidate verfügbar. |
| react | 19.3.1 | 19.3.1 (2026-10-14) | 2026-12-18 | gepflegt |
| react-dom | 19.3.1 | 19.3.1 (2026-10-14) | 2026-12-18 | gepflegt |
| reflect-metadata | 0.2.2 | 0.2.2 (2024-03-29) | 2024-03-29 | Ausnahme – Stabil, keine Änderungen nötig; offizielle Voraussetzung von NestJS. Erneut prüfen, sobald NestJS ohne auskommt. |
| rxjs | 7.8.2 | 7.8.2 (2025-02-22) | 2026-10-09 | gepflegt – Pflichtabhängigkeit von NestJS. |
| supertest | 7.3.2 | 7.3.2 (2026-11-07) | 2026-11-16 | gepflegt |
| tailwindcss | 4.3.5 | 4.3.5 (2026-11-06) | 2026-12-09 | gepflegt |
| tsx | 4.23.16 | 4.23.16 (2026-12-12) | 2026-12-12 | gepflegt |
| turbo | 2.11.17 | 2.11.17 (2026-12-17) | 2026-12-17 | gepflegt |
| typescript | 5.9.3 | 7.1.2 (2026-12-17) | 2026-12-17 | gepflegt – Verwendet 5.9.3; 7.x (nativer Compiler) wird nach Prüfung der Werkzeugkompatibilität eingeführt. |
| typescript-eslint | 8.76.0 | 8.76.0 (2026-12-14) | 2026-12-19 | gepflegt |
| unplugin-swc | 1.6.0 | 2.0.0 (2026-09-21) | 2026-09-21 | gepflegt – Verwendet 1.6 (nur Tests, Decorator-Metadaten). |
| vite | 8.4.4 | 8.4.4 (2026-12-15) | 2026-12-15 | gepflegt |
| vitest | 5.1.2 | 5.1.2 (2026-11-25) | 2026-12-16 | gepflegt |
| zod | 4.6.7 | 4.6.7 (2026-10-12) | 2026-12-12 | gepflegt |

Ausnahmen, die im Lauf der Phasen erneut zu bewerten sind: `reflect-metadata` (stabil, keine Releases seit 2024; Abhängigkeit des Frameworks).
