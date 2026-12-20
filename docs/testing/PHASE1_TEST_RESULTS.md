# Testergebnisse Phase 1

Lauf: 2026-12-19, lokal (Linux, Node 22.23, PostgreSQL 16 und Redis 7 in Docker), Stand des Commits
mit diesem Dokument. Die CI auf GitHub wiederholt dieselben Prüfungen bei jedem Push.

## Zusammenfassung

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Lint (ESLint, 18 Aufgaben ohne Cache + Skripte) | `pnpm lint` | ✅ 0 Fehler, 0 Warnungen |
| Typprüfung (TypeScript strict, 18 Aufgaben ohne Cache) | `pnpm typecheck` | ✅ 0 Fehler |
| Übersetzungen und fest codierte Texte | `pnpm check:i18n` | ✅ 121 Schlüssel je Sprache (fr/de/en), keine fest codierten Texte |
| Unit-Tests | `pnpm test:unit` | ✅ **110 bestanden**, 0 fehlgeschlagen |
| Integrationstests (echtes PostgreSQL/Redis) | `pnpm test:integration` | ✅ **96 bestanden**, 0 fehlgeschlagen |
| End-to-End (Playwright, Desktop + Tablet) | `pnpm test:e2e` | ✅ **9 bestanden**, 1 bewusst übersprungen*, 0 fehlgeschlagen |
| Build (alle Pakete, Backoffice) | `pnpm build` | ✅ |
| Rückverfolgbarkeit | `pnpm traceability --check` | ✅ 123 MUST-Anforderungen Phase 1: 95 durch Tests, 28 begründete Ausnahmen, 0 ohne Nachweis |
| Lizenzen | `pnpm check:licenses` | ✅ 496 Pakete, keine nicht freigegebene Lizenz |
| Abhängigkeits-Scan | `pnpm audit --prod --audit-level high` | ✅ keine bekannten Schwachstellen (nach DEC-051) |
| Container | `docker compose --profile app up` | ✅ Migration, API, Worker, Backoffice laufen; Readiness `ok` |
| **Abnahme-Suite** | `pnpm test:acceptance --phase 1` | ✅ alle 9 Stufen bestanden |

\* Die 2FA-Einrichtung des Owners ist je Testdatenbank nur einmal möglich und läuft daher nur im Projekt „desktop“.

**Gesamt: 215 automatisierte Tests bestanden, 0 fehlgeschlagen.**

## Einzelergebnisse

| Paket | Art | Tests | Inhalt (Auszug) |
|---|---|---|---|
| `@boho/auth` | Unit | 34 | Argon2id, Passwortrichtlinie, TOTP inkl. Replay, Base32, Feldverschlüsselung, Tokens, Sperrlogik, PIN-Richtlinie |
| `@boho/domain` | Unit | 15 | UUIDv7, Geschäftstag über Sommer-/Winterzeit, Geld in Cent, Basispunkte; Abdeckung ≥ 90 % (erzwungen) |
| `@boho/permissions` | Unit | 11 | Katalog, Rollenvorlagen, SUPER_ADMIN ohne Mandantendaten, Einschränkungen |
| `@boho/integrations` | Unit | 10 | Zahlungssimulator (Idempotenz, verlorene Antwort, Webhook-Signatur), Benachrichtigungen, Captcha, Scanner |
| `@boho/translations` | Unit | 9 | Schlüsselgleichheit fr/de/en, Ersatzsprache, Fehlercodes übersetzt, Formatierung Beträge/Datum |
| `@boho/validation` | Unit | 7 | Zod-Schemata, unbekannte Felder abgelehnt, Einstellungen |
| `@boho/database` | Unit | 6 | kanonisches JSON, Audit-Hash, Redaktion, Verbindungsrollen |
| `@boho/api` | Unit | 15 | Routen ↔ OpenAPI aktuell, öffentliche Endpunkte, Fehlercodes, Systemrolle nur an erlaubten Stellen, keine unsicheren SQL-Aufrufe, Konfiguration, Log-Redaktion, explizite DI, keine DELETE-Routen für Stammdaten |
| `@boho/admin-web` | Unit | 3 | alle verwendeten Übersetzungsschlüssel vorhanden, Rollennamen, CSRF-Cookie |
| `@boho/database` | Integration | 27 | RLS-Isolation, DB-Rollen, append-only, Audit-Kette inkl. Manipulationserkennung, Schema-Konventionen, Bereitstellung, Seed, Migrationen inkl. Szenario 12 |
| `@boho/database` | Integration | 5 | Backup verschlüsselt, Wiederherstellung mit Plausibilität (Szenario 13), Manipulation erkannt + Alarm, falscher Schlüssel, Namensschutz |
| `@boho/api` | Integration | 22 | Anmeldung, Sperre, 2FA, Refresh-Rotation und Wiederverwendung, CSRF, Passwort, Sitzungen, Header |
| `@boho/api` | Integration | 10 | Gerätekopplung, Geräte-Token, PIN-Anmeldung und -Sperre, Widerruf |
| `@boho/api` | Integration | 24 | Benutzer, Rollen, Mitarbeiter, Standorte, Einstellungen, Audit über API, Plattform |
| `@boho/api` | Integration | 5 | Matrix aller geschützten Endpunkte: 401, 403, 400, fremder Mandant 404 |
| `@boho/api` | Integration | 3 | Worker: Heartbeat, Audit-Prüfung, unbekannte Jobs |
| `@boho/admin-web` | E2E | 9 (+1) | Fehlermeldung übersetzt, 2FA-Einrichtung bis Audit-Prüfung, Rechte im Menü, Sprachwechsel, Sitzungen widerrufen, Nonce-CSP ohne Verstöße |

## Nicht automatisiert geprüft

Siehe Ausnahmen in `docs/testing/traceability-exceptions.md` und den manuellen Abnahmeplan
`docs/testing/PHASE1_ACCEPTANCE.md`. Der Secret-Scan (gitleaks) und der Image-Scan (Trivy) laufen nur in der CI,
weil die Images in der Entwicklungsumgebung nicht geladen werden konnten.

## CI-Lauf auf GitHub

Lauf 50557183090 auf Commit b846bf4, Branch `claude/peaceful-goldberg-cjxxg1`:

| Job | Ergebnis |
|---|---|
| Lint, Typen, Tests, Rückverfolgbarkeit | bestanden |
| Secret-Scan (TST-017, gitleaks) | bestanden |
| Container-Images (ARC-022, Trivy HIGH/CRITICAL) | bestanden |

Der vorherige Lauf hatte im Image-Scan 35 Funde gemeldet. Alle lagen im npm/yarn des Node-Basis-Images,
nicht in BOHO-OS-Abhängigkeiten. Die Laufzeit-Images enthalten seitdem keinen Paketmanager mehr.
