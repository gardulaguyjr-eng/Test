# Änderungsprotokoll

## 2026-12-20 – Phase 2 (in Arbeit)

Arbeitsplan: `docs/plans/PHASE2_PLAN.md`. Entscheidungen DEC-052 (POS als PWA, Ordner `apps/pos-web`),
DEC-053 (kein Lightspeed-Connector), DEC-054 (vorläufige Standards).

**Modul 2.1 – Preis- und Steuerlogik** (abgeschlossen)
- `packages/domain`: Preislistenwahl nach Bereich, Verkaufsart, Zeitfenster und Priorität; Variantenpreise;
  Verfügbarkeit; Modifier-Prüfung; Rabatte mit Rollengrenze; Positionsbetrag; Menüpreis und
  Steueraufteilung; Steuersatz aus Klasse, Verkaufsart und Datum; Brutto→Netto; Steuerzusammenfassung
  (`PER_RATE`/`PER_LINE`); ganzzahlige Rundung und Verteilung nach größten Resten.
- UUIDv7 über Web-Crypto statt `node:crypto`, damit `domain` auch im Browser (POS) läuft.
- `packages/pricing-engine`, `packages/tax-engine`: Fassaden über `domain` (DEC-004).
- Tests: 135 neue Fälle (TST-042), Abdeckung `domain` 100 % Zeilen / 97,5 % Zweige.
- Dokumentation: `docs/architecture/pricing-and-tax.md`.

## 2026-12-19 – Phase 1: Fundament

Nur Phase 1; keine Funktionen späterer Phasen. Alle Daten fiktiv (Testrestaurant „Bistro Démo“).

**Repository und Werkzeuge**
- Monorepo mit pnpm 10 und Turborepo; TypeScript strict; ESLint; Vitest; Playwright.
- Apps: `api` (NestJS), `admin-web` (Next.js 16, Tailwind 4); Platzhalter `pos-app`, `reservation-web`,
  `kitchen-display`, `local-bridge` (nur README).
- Pakete: `domain`, `permissions`, `auth`, `validation`, `translations`, `integrations`, `database`,
  `shared-types`, `test-utils`; Platzhalter `ui`, `tax-engine`, `pricing-engine`, `receipt-engine`,
  `printing`, `offline-sync`.

**Lokale Umgebung**
- `docker-compose.yml`: PostgreSQL 16, Redis 7 (Passwort), Profil `app` mit Migration, API, Worker, Backoffice.
- `pnpm setup:env` erzeugt `.env` mit Zufallsgeheimnissen; `.env.example` ohne Werte.
- Dockerfiles für API/Worker und Backoffice (Nicht-root).

**Datenbank (Prisma 7)**
- Mandanten, Standorte, Benutzer, Mitgliedschaften, Mitarbeiter, Rollen, Permissions, Rollenzuweisungen,
  Geräte, Kopplungscodes, Sitzungen, Wiederherstellungscodes, Reset-Tokens, Audit-Log, Einstellungen.
- Vier Datenbankrollen (Eigentümer, Anwendung, System, Berichte); Row-Level-Security; append-only-Trigger;
  zusammengesetzte Fremdschlüssel gegen mandantenübergreifende Bezüge; transaktionale Migrationen.
- Seed für zwei fiktive Mandanten.

**Authentifizierung und Rechte**
- Argon2id, Passwortrichtlinie, Kontosperre mit steigender Dauer, Rate Limiting (Redis).
- Access Token 15 min in HttpOnly-Cookie, rotierende Refresh Tokens mit Wiederverwendungserkennung, CSRF-Schutz.
- TOTP-2FA (Pflicht für OWNER/MANAGER/SUPER_ADMIN), Wiederherstellungscodes, Passwort-Reset.
- Gerätekopplung (Ed25519), Gerätewiderruf, Mitarbeiter-PIN auf gekoppelten Geräten.
- 56 Permissions im Katalog, 9 Rollenvorlagen, eigene Rollen, Schutz gegen Rechteausweitung,
  Sitzungsende nach Rechteänderung.
- Audit-Log mit Hash-Kette je Mandant, tägliche Integritätsprüfung im Worker.

**API**
- 44 Endpunkte unter `/api/v1`, OpenAPI 3.1 aus dem Code (`docs/api/openapi.json`).
- Einheitliches Fehlerformat (nur Codes), Korrelations-ID, Security-Header, redigierte JSON-Logs.

**Backoffice**
- Anmeldung inkl. 2FA-Einrichtung und Mandantenauswahl, Übersicht, Benutzer (Entsperren), Rollen,
  Audit-Log mit Integritätsprüfung, Sitzungen; FR/DE/EN; Nonce-CSP.

**Betrieb und Qualität**
- Backup (`pg_dump` + age, Prüfsumme, Aufbewahrung) und automatisierter Wiederherstellungstest.
- CI (GitHub Actions): Lint, Typprüfung, Übersetzungsprüfung, Unit-, Integrations- und E2E-Tests,
  Rückverfolgbarkeit, OpenAPI-Abgleich, Lizenzen, `pnpm audit`, Secret-Scan, Container-Build und -Scan.
- `pnpm test:acceptance --phase 1`; Rückverfolgbarkeitsmatrix `docs/testing/traceability.md`.

**Dokumentation**
- `docs/operations/LOCAL_SETUP.md`, `docs/security/asvs-checklist.md`, `docs/security/public-endpoints.md`,
  `docs/compliance/licenses.md`, `docs/compliance/dependency-review.md`, `docs/KNOWN_ISSUES.md`,
  `docs/testing/PHASE1_ACCEPTANCE.md`, `docs/testing/PHASE1_TEST_RESULTS.md`.
- `DECISION_LOG.md`: DEC-041…051; `DATABASE_MODEL.md` §6: Umsetzungsstand und Abweichungen.

## 2026-12-19 – Phase 0: Prüfung und Spezifikationsdokumente

- Prüfbericht `docs/REVIEW_PHASE0.md`: 13 Widersprüche, 26 fehlende Funktionen,
  14 Vereinfachungen.
- 15 Spezifikationsdokumente unter `docs/` mit eindeutigen Anforderungs-IDs und
  Priorität (MUST/SHOULD/COULD/OUT_OF_SCOPE).
- Phasenfolge angepasst (Anzahlungen/Online-Shop → Phase 4, Produktionsplanung → Phase 6).
- `docs/phase-0/` als Verlauf gekennzeichnet.
- Kein Anwendungscode.

## 2026-12-19 – Phase 0 (Entwurf)

- Phase-0-Unterlagen erstellt: Verständnis, offene Fragen, Funktionsmatrix,
  Architektur, Datenflüsse, vorläufiges Datenmodell, externe Anbieter,
  Risikoanalyse, Phasen mit Abnahmekriterien, Komplexitätsschätzung,
  Entscheidungsliste.
- Kein Programmcode. Wartet auf Freigabe durch den Betreiber.
