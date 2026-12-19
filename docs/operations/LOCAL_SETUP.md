# Lokale Entwicklungsumgebung (OPS-014)

Ziel: Eine neue Person richtet die Umgebung ohne weitere Hilfe ein und führt alle Tests aus.
Es werden ausschließlich fiktive Daten verwendet (Testrestaurant „Bistro Démo“, OPS-011).

## 1. Voraussetzungen

| Werkzeug | Version | Hinweis |
|---|---|---|
| Node.js | 22 LTS (`.nvmrc`) | z. B. über `nvm use` |
| pnpm | 10.28 (über `corepack enable`) | Version steht in `package.json` → `packageManager` |
| Docker mit Compose v2 | aktuell | für PostgreSQL 16 und Redis 7 |
| Für Backup-Tests | `pg_dump`/`pg_restore` 16, `age` | Ubuntu: `apt install postgresql-client-16 age` |

## 2. Einrichtung

```bash
corepack enable
pnpm install
pnpm setup:env          # erzeugt .env mit zufälligen Passwörtern (nicht committen)
pnpm dev:up             # startet postgres und redis (nur an 127.0.0.1 gebunden)
pnpm db:migrate         # Migrationen auf die Datenbank "boho"
pnpm db:seed            # fiktives Testrestaurant; gibt die Mitarbeiter-PINs aus
```

Das Passwort aller Demo-Konten steht in `.env` unter `SEED_DEFAULT_PASSWORD`.

| Konto | Rolle | Mandant |
|---|---|---|
| `platform@boho-demo.example.com` | SUPER_ADMIN (Plattform) | – |
| `owner@demo-bistro.example.com` | OWNER (2FA wird bei der ersten Anmeldung eingerichtet) | Bistro Démo |
| `manager@demo-bistro.example.com` | MANAGER (2FA Pflicht) | Bistro Démo |
| `compta@demo-bistro.example.com` | ACCOUNTING | Bistro Démo |
| `host@demo-bistro.example.com` | HOST | Bistro Démo |
| `owner@demo-isolation.example.com` | OWNER | Café Isolation Test (zweiter Mandant für Isolationsprüfungen) |

Mitarbeiter (PIN): Alex Service, Sam Bar, Robin Cuisine, Charlie Extra (Bistro Démo), Kim Service (Café Isolation Test).

## 3. Starten

```bash
pnpm --filter @boho/api dev        # API auf http://localhost:4000/api/v1 (OpenAPI: docs/api/openapi.json)
pnpm --filter @boho/api exec tsx --conditions=source --env-file=../../.env src/worker.ts   # Worker
pnpm --filter @boho/translations build && pnpm --filter @boho/admin-web dev   # Backoffice http://localhost:3000
```

Alternativ alles in Containern: `docker compose --profile app up -d --build`
(Migration läuft automatisch; Seed danach mit `pnpm db:seed`).

## 4. Prüfungen

```bash
pnpm lint
pnpm typecheck
pnpm check:i18n            # Übersetzungen, fest codierte Texte
pnpm test:unit
pnpm test:integration      # braucht laufendes postgres/redis; legt eigene Datenbanken boho_test_* an
pnpm build
pnpm test:e2e              # Playwright; einmalig: pnpm --filter @boho/admin-web exec playwright install chromium
pnpm traceability          # erzeugt docs/testing/traceability.md
pnpm check:licenses        # erzeugt docs/compliance/licenses.md
pnpm test:acceptance --phase 1   # alles oben in der Reihenfolge der Abnahme
```

Hinweise:
- Telemetrie von Next.js/Turborepo abschalten: `export NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1`.
- Ist ein passender Chromium bereits vorhanden (z. B. in einer abgeschotteten Umgebung), kann er mit
  `PLAYWRIGHT_CHROMIUM_PATH=/pfad/zu/chromium` verwendet werden.
- Integrationstests löschen nur Datenbanken mit dem Präfix `boho_test_`; die Entwicklungsdatenbank `boho` bleibt unberührt.

## 5. Datenbank zurücksetzen (nur lokal)

```bash
docker compose exec postgres psql -U postgres -c "DROP DATABASE boho WITH (FORCE)" -c "CREATE DATABASE boho OWNER boho_owner"
docker compose exec postgres psql -U postgres -d boho -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO boho_owner;"
pnpm db:migrate && pnpm db:seed
```

Komplett neu (inkl. Rollen): `docker compose down -v && pnpm dev:up`.

## 6. Backup lokal ausprobieren

```bash
age-keygen -o ~/boho-backup-key.txt            # privater Schlüssel: NICHT auf den Server
export PGHOST=127.0.0.1 PGUSER=boho_owner PGPASSWORD=<BOHO_OWNER_PASSWORD aus .env> PGDATABASE=postgres
BOHO_DB_NAME=boho BACKUP_DIR=/tmp/boho-backups BACKUP_AGE_RECIPIENT=<age1… aus der Schlüsseldatei> \
  infrastructure/backups/backup.sh
BACKUP_AGE_IDENTITY=~/boho-backup-key.txt infrastructure/backups/restore-test.sh /tmp/boho-backups/<datei>.dump.age
```

## 7. Neue Abhängigkeiten

Vor der Aufnahme: aktive Pflege prüfen und in `docs/compliance/dependency-review.md` eintragen;
`pnpm check:licenses` muss grün bleiben (Regel 29/30, ARC-020).
