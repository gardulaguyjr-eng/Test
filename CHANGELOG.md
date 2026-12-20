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

**Modul 2.2 – Katalog in der Cloud** (abgeschlossen)
- Migration `20261220000000_catalog` (additiv, 16 neue Tabellen): Steuerklassen und unveränderliche
  Steuersätze mit Gültigkeit, Kategorien (Baum), Gänge, Kennzeichnungen, Modifiergruppen/-optionen,
  Artikel (einfach, offen, Menü), Varianten, Menü-Slots, Preislisten mit Bereich/Verkaufsart/Zeitfenster/
  Priorität, Preise, „ausverkauft“ je Standort, POS-Tastenlayouts. RLS, zusammengesetzte Fremdschlüssel,
  CHECK-Regeln, Teilindizes für eindeutige Preise; `boho_app` darf Stammdaten nicht löschen und
  Steuersätze nur archivieren; `boho_system` hat keinen Zugriff.
- API: 33 Endpunkte unter `/tax/*`, `/catalog/*`, `/history/:resourceType/:id` mit optimistischer
  Sperre (Version), Archivieren statt Löschen, Audit in derselben Transaktion (Preisänderungen mit
  hinzugefügt/geändert/entfernt), Preis- und Steuervorschau zu einem Zeitpunkt.
- Backoffice: Seiten Artikel (inkl. Varianten, Allergene, Kennzeichnungen, Modifier, ausverkauft),
  Kategorien/Gänge/Kennzeichnungen, Modifier, Preislisten mit Preisprüfung, Steuerklassen; Änderungsverlauf.
  Beträge werden ohne Fließkomma erfasst (`lib/money.ts`).
- Seed: fiktiver Katalog für „Bistro Démo“ (fiktive Steuersätze, 8 Artikel, Menü, Happy Hour,
  Take-away), über die App-Rolle mit Mandantenkontext; minimaler Katalog im Isolationsmandanten.
  `pnpm db:seed` ergänzt den Katalog auch in bestehenden Demo-Mandanten (nur wenn noch keiner existiert).
- Tests: 23 API-Integrationstests (TST-043), 7 Datenbanktests, Endpunkt-Matrix um alle Katalog-Routen
  erweitert (401/403/400/fremder Mandant 404), 4 Unit-Tests Betragseingabe, 1 E2E-Ablauf.
- Behoben: `pnpm openapi` rief ein nicht vorhandenes Skript auf und endete trotzdem mit Exit-Code 0;
  der CI-Schritt „OpenAPI aktuell“ war dadurch wirkungslos (die Aktualität prüfte weiterhin der Unit-Test ARC-005). `docs/api/openapi.json` neu erzeugt.
- Behoben: Der Migrationstest erwartete fest zwei Migrationen; er zählt jetzt die vorhandenen Ordner.

**Modul 2.3 – Tischplan, Produktionsstationen, Drucker** (abgeschlossen)
- Migration `20261221000000_floor_stations` (additiv; 7 neue Tabellen, 2 neue optionale Spalten):
  Bereiche, Tische, Tischkombinationen, Produktionsstationen, Drucker, Druckrouten;
  `products.productionStationId`, `pos_layouts.areaId`. RLS, zusammengesetzte Fremdschlüssel (Tisch und
  Bereich am selben Standort), Teilindizes für eindeutige Tisch- und Kombinationsnamen je Standort,
  CHECK-Regeln für Plätze, Geometrie, Port, Papierbreite und Ersatzdrucker; kein Löschen.
- API: 17 Endpunkte unter `/floor/*`, `/stations/*`, `/printers/*`; Tischplan wird in einer Transaktion mit
  Version je Tisch gespeichert (alles oder nichts); Routen je Standort mit Ausnahme je Bereich;
  Ersatzdrucker ohne Kreis; Archivsperren (Bereich mit Tischen, Tisch in Kombination, genutzter Drucker).
- Katalog: Artikel → Produktionsstation (CAT-013), Preislisten und Tastenlayouts mit geprüften Bereichen.
- Backoffice: grafischer Tischplan-Editor (SVG; Ziehen mit Maus/Finger, Pfeiltasten, Drehen mit R),
  Bereiche, Tische, Kombinationen; Seite Stationen und Drucker mit Routen; Station im Artikelformular.
- Seed: fiktiver Plan (Salle, Véranda, Terrasse mit 13 Tischen und 2 Kombinationen), Stationen
  Küche/Bar/Dessert, drei Drucker im Dokumentationsnetz 192.0.2.0/24, Terrassen-Preisliste.
- Tests: 26 API-Integrationstests (TST-044), 5 Datenbanktests, Matrix um 7 Routen mit `:id` erweitert,
  E2E-Ablauf (Tisch per Tastatur verschieben und speichern, Tisch anlegen, Drucker und Route anlegen).
- Behoben (vor Auslieferung, durch die Tests gefunden): Ein neuer Drucker mit Ersatzdrucker wurde
  fälschlich als Kreis abgelehnt.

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
