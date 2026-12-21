# Phase 2 – Arbeitsplan

Stand: 2026-12-20 · Grundlage: ROADMAP.md (Phase 2), PRODUCT_REQUIREMENTS.md, ARCHITECTURE.md,
OFFLINE_STRATEGY.md, PRINTING_STRATEGY.md, DATABASE_MODEL.md, SECURITY.md, TEST_STRATEGY.md,
DECISION_LOG.md, OPEN_QUESTIONS.md und der Code-Stand von Commit 27cf6c2.

## 1. Ausgangslage

- Git: Branch `claude/peaceful-goldberg-cjxxg1`, sauber, Stand 27cf6c2 (Phase 1 inkl. grüner CI).
- Vorhanden: Auth, Geräte (Kopplung, Geräteschlüssel), PIN, Rollen/Permissions (56 Schlüssel,
  darunter bereits `product.edit`, `price.edit`, `product.soldout.toggle`, `table.layout.edit`,
  `order.*`, `device.manage`, `settings.edit`, `offline.extended`), Audit-Log mit Hash-Kette,
  RLS, Worker, Backoffice-Grundgerüst, Prüfskripte (i18n, Rückverfolgbarkeit, Lizenzen).
- Platzhalter ohne Funktion: `packages/offline-sync`, `printing`, `pricing-engine`, `tax-engine`,
  `receipt-engine`, `ui`; `apps/local-bridge`, `apps/pos-app` (nur README).
- Phase-1-Tabellen werden **nicht verändert**, nur ergänzt (rückwärtskompatibel).

## 2. Module und Reihenfolge

Jedes Modul wird mit Tests, Migration (falls nötig), Dokumentation und eigenem Commit abgeschlossen.

**Stand:** Modul 2.1 abgeschlossen (Commit d961366), Modul 2.2 abgeschlossen (Commit 3fb04fa), Modul 2.3 abgeschlossen (Commit b1343e5), Modul 2.4–2.5 abgeschlossen (Commit 58b3401), Modul 2.6 abgeschlossen (Commit 6e0b3b3), Modul 2.7 abgeschlossen (Commit 0376ade), Modul 2.8 abgeschlossen (Commit 1c0624f), Modul 2.9 abgeschlossen (Commit ad9571d), Modul 2.10 abgeschlossen (Commit 7462dcd), Modul 2.11 abgeschlossen (Commit 21e19ce), Modul 2.12 abgeschlossen. Phase 2 wartet auf die manuelle Abnahme (`docs/testing/PHASE2_ACCEPTANCE.md`).

| # | Modul | Anforderungen | Ergebnis |
|---|---|---|---|
| 2.1 | Domänenlogik Preise und Steuern (`packages/domain`, Fassaden `pricing-engine`, `tax-engine`) | CAT-006, 009, 010, TAX-001…003, 005, POS-012, POS-015, TST-042 | reine Funktionen: Preislistenwahl (Bereich, Verkaufsart, Zeitplan, Priorität), Modifier-Prüfung, Menüpreis, Rabatte, Steueraufteilung brutto→netto; ≥ 50 Tabellenfälle |
| 2.2 | Katalog in der Cloud | CAT-001…005, 007, 008, 011…016, 018, I18N-004, GEN-007 | Tabellen + API + Backoffice-Seiten: Steuerklassen/-sätze, Kategorien, Artikel, Varianten, Modifier, Menüs, Gänge, Preislisten, Verfügbarkeit, POS-Tastenlayout; Änderungsverlauf je Datensatz aus dem Audit-Log |
| 2.3 | Tischplan und Stationen | TBL-001…004, PRT-006, 007, 019, 021 | Bereiche, Tische, Kombinationen, grafischer Editor im Backoffice; Produktionsstationen, Drucker, Routen |
| 2.4 | Uploads | SEC-011 | Artikelbilder/Logos: Inhaltsprüfung, Größenlimit, `FileScanner` (ClamAV-Adapter + Testscanner), `ObjectStorage` (lokales Dateisystem für Entwicklung; S3-kompatibel nach Hosting-Entscheidung) |
| 2.5 | Import/Export | GEN-008, CAT-019, MIG-001 (generisch), MIG-007, MIG-008 | CSV/XLSX mit Vorschau, Validierung, Fehlerprotokoll, idempotent über externe Schlüssel, Abgleichbericht |
| 2.6 | Druck (`packages/printing`) | PRT-001, 008…011, 016, 017, 024, 025, TST-013, TST-030 | deterministischer ESC/POS-Renderer (80 mm, Codepage mit €), Bon-Layouts, Snapshot-Tests, TCP-Druck-Simulator (Erfolg, Timeout, Abbruch, Papier leer) |
| 2.7 | Bestell-Domäne und Sync-Protokoll (`packages/domain`, `packages/offline-sync`, `packages/validation`) | POS-001, 003…011, 013, 014, 018…020, 022, TBL-005…007, 010, OFF-003, 008, 020, 021 | Befehle mit UUIDv7 und `schemaVersion` (Zod), reiner Zustandsautomat für Bestellung/Tisch, Konfliktregeln §5 |
| 2.8 | Local Bridge (`apps/local-bridge`) | ARC-006…008, OFF-002, 005…007, 017, 019, 023, 026, AUTH-014, 016, PERM-005, 007, AUD-006, SEC-003, PRT-004, 005, 012, 018, 020, 022, CAT-012, NFR-003 | NestJS + SQLite (WAL), Journal mit `locationSeq`, LAN-API + WebSocket, Rechte-Schnappschuss, Manager-Freigabe, Druck-Spooler mit Wiederholung/Ersatzdrucker, Sync zur Cloud |
| 2.9 | Sync-Endpunkte in der Cloud | OFF-004, 006, 007, 009, 021, ARC-021, MON-005, 007 | `/sync/push` (idempotent je eventId), `/sync/pull` (Versions-Cursor), Spiegeltabellen für Bestellungen, Konfliktliste, Bridge-Heartbeat |
| 2.10 | POS-Oberfläche | ARC-010, 011, POS-016, 017, 023, OFF-010, NFR-001, 002, 004, 006, 007, 010, 011 | nach DEC-002 (siehe §5, Frage 1): Outbox, Lese-Cache, Statusleiste, Tischplan, Bestellbildschirm, Modifier, Gänge, Senden, Storno mit Freigabe, PIN-Wechsel, Auto-Abmeldung |
| 2.11 | Betrieb und Monitoring | OPS-007, 008, 012, 015, MON-004…007, 013, BAK-008, SEC-020, SEC-021 | Bridge-Container + Installationsskript, Update mit Selbstprüfung/Rückfall, stündlicher SQLite-Snapshot, Metriken, Feature-Flags, Härtungsanleitung |
| 2.12 | Gesamttests und Abnahme | TST-009…011, OFF-022, NFR-* | E2E mit zwei simulierten Tablets, Offline-Test (Cloud getrennt), Sync-Chaos (doppelt, verspätet, umsortiert, verloren), Messung der Zielzeiten, manueller Abnahmeplan |

## 3. Betroffene Datenmodelle (neu, additive Migrationen)

| Bereich | Tabellen |
|---|---|
| Steuern | `tax_classes`, `tax_rates` |
| Katalog | `categories`, `products`, `product_variants`, `modifier_groups`, `modifier_options`, `product_modifier_groups`, `menu_slots`, `courses`, `price_lists`, `price_list_items`, `product_availability`, `pos_layouts`, `labels` (eigene Kennzeichnungen) |
| Tischplan | `areas`, `tables`, `table_combinations` |
| Küche/Druck | `production_stations`, `printers`, `station_routes` |
| Bestellung (Spiegel der Bridge) | `orders`, `order_lines`, `order_line_modifiers`, `kitchen_tickets`, `kitchen_ticket_items`, `print_jobs` (nur Status-Spiegel) |
| Sync | `domain_events` (append-only, eindeutige `eventId`), `sync_cursors`, `sync_conflicts`, `bridge_heartbeats` |
| Uploads, Importe | `files`, `import_runs`, `import_rows` |
| Bridge (SQLite) | Teilmenge mit identischen Feldnamen (DB-017) + `journal`, `outbox_cloud`, `print_queue`, `rights_snapshot` |

Alle Tabellen: `tenant_id`, RLS-Policy, `version`, Standardfelder, Archivierung statt Löschung.
Allergen-Katalog (14 EU-Allergene) als Code-Konstante, wie der Permission-Katalog (DEC-044-Muster).

## 4. Betroffene APIs (neu)

- Cloud (`/api/v1`): `/catalog/*`, `/tax/*`, `/floor/*`, `/stations`, `/printers`, `/pos-layouts`,
  `/files`, `/imports`, `/history/:type/:id`, `/sync/push`, `/sync/pull`, `/sync/conflicts`,
  `/bridges/heartbeat`. Alle mit Authentifizierung, Permission-Prüfung, Fremdmandanten-Test.
- Bridge (LAN, `/lan/v1`): `/session/pin`, `/commands`, `/state`, `/approvals`, `/printers/:id/test`,
  WebSocket `/lan/v1/ws`. Authentifizierung über Geräteschlüssel (Phase 1) und PIN-Sitzung.
- Bestehende Phase-1-Endpunkte bleiben unverändert; OpenAPI-Diff zeigt nur Ergänzungen.
- Neue Permissions nur, wenn nötig (Vorschlag: `printer.manage`, `order.return`, `catalog.import`);
  sie werden den Rollenvorlagen zugeordnet, bestehende Zuordnungen bleiben.

## 5. Entscheidungen vor bzw. während der Umsetzung

| Thema | Vorgehen |
|---|---|
| DEC-002 POS-Technologie | entschieden: installierbare Web-App (DEC-052); Umsetzung mit Vite + React (DEC-061) |
| DEC-005 Datenzugriff der Bridge | technische Entscheidung nach Prototyp in Modul 2.8, Eintrag im DECISION_LOG |
| Q-LEG-13 Menü-Steueraufteilung | Verfahren konfigurierbar, Standard „anteilig nach Einzelpreisen“ (Vorschlag), Bestätigung durch Fiduciaire in Phase 3 |
| Q-LEG-03 Steuerklassen | nur Konfiguration; Seed mit fiktiven Testsätzen, deutlich als Testdaten gekennzeichnet |
| Q-OPS-02 Tischliste | fiktiver Tischplan im Seed; echter Plan per Editor/Import, sobald geliefert |
| Q-FUN-01 Rabattgrenzen | Permission-Constraint `maxDiscountBp`, Standardwerte aus SECURITY §2.1 |
| Q-FUN-09 Kennzeichnungen | frei konfigurierbare Liste, Seed: vegan, vegetarisch, scharf |
| Q-HW-01/02/04/05 Hardware | Umsetzung gegen Simulatoren; Abnahmekriterium 7 (echte Hardware) bleibt bis zur Antwort offen |
| Q-MIG-01/Q-TEC-07 Lightspeed | generischer CSV/XLSX-Import; Lightspeed-Zuordnung erst mit Exportmuster oder Freigabe des Connectors |

## 6. Risiken

| # | Risiko | Gegenmaßnahme |
|---|---|---|
| R2-1 | Phase 2 ist die größte Phase (Schätzung 30–45 Personenwochen); Kontext und Zeit reichen nicht für alles in einem Durchgang | Module einzeln abschließen und pushen; Zwischenstand jederzeit nachvollziehbar |
| R2-2 | TLS im LAN: iPads vertrauen selbstsignierten Zertifikaten nicht ohne Profil/MDM | Optionen in Modul 2.8 dokumentieren (MDM-Profil mit Standort-CA oder öffentliches Zertifikat per DNS-Challenge); Entscheidung mit Hosting/Domain (Q-TEC-05) |
| R2-3 | Native SQLite-Bibliothek auf dem Mini-PC (x64/ARM) | Container-Build für beide Architekturen in CI; Alternative `node:sqlite` geprüft |
| R2-4 | Unbekannte Drucker (Codepage, Statusabfrage) | Codepage konfigurierbar, Simulator; Test an echter Hardware vor Abnahme |
| R2-5 | Stammdatenänderung während offenem Tisch | Snapshots in Positionen (OFF-020), Tests |
| R2-6 | Doppelte Wirkung bei Wiederholung | eventId-Idempotenz auf Bridge und Cloud, Chaos-Tests |
| R2-7 | Zeitabweichung Tablet ↔ Bridge | fachliche Zeit setzt die Bridge (OFF-019), Warnung > 2 min |
| R2-8 | Steueraufteilung von Menüs rechtlich ungeklärt | konfigurierbar, Bestätigung Q-LEG-13 vor Phase 3 |

## 7. Destruktive Änderungen

Keine geplant. Alle Migrationen sind additiv. Falls doch eine nötig wird (z. B. Umbenennung
`apps/pos-app` → `apps/pos-web` bei einer PWA – nur ein Platzhalter-Ordner), wird sie vorher genannt.
