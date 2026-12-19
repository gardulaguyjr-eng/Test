# BOHO OS – Architektur

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe** · Entscheidungen: DECISION_LOG.md

## 1. Überblick

```mermaid
flowchart TB
  subgraph Internet
    Guest["Gast (Browser)"]
    PSP["Zahlungsanbieter (PCI-DSS)"]
    MSG["E-Mail-/SMS-Anbieter"]
  end

  subgraph Cloud["Cloud (EU) · getrennte Umgebungen local / ci / staging / production"]
    RW["reservation-web (Next.js)"]
    AW["admin-web (Next.js)"]
    API["api (NestJS)\nREST + OpenAPI · WebSocket · Sync-Endpunkte · Webhooks"]
    WRK["worker (NestJS + BullMQ)"]
    PG[("PostgreSQL")]
    RD[("Redis")]
    OBJ[("Objektspeicher")]
  end

  subgraph Restaurant["Restaurant · Betriebs-WLAN/VLAN"]
    BR["local-bridge (NestJS, SQLite)\nMini-PC + USV"]
    POS["POS-Tablets\nOutbox + Lese-Cache"]
    KDS["KDS-Bildschirme\n(Web, von der Bridge ausgeliefert)"]
    PRN["ESC/POS-Drucker"]
    TERM["Kartenterminal"]
  end

  Guest --> RW --> API
  AW --> API
  API --> PG
  API --> RD
  WRK --> RD
  WRK --> PG
  WRK --> OBJ
  WRK --> MSG
  API <--> PSP
  TERM <--> PSP
  BR <== "Sync (HTTPS, Geräteschlüssel)" ==> API
  POS <== "LAN (TLS, WebSocket/HTTP)" ==> BR
  KDS <== "LAN (TLS, WebSocket)" ==> BR
  BR --> PRN
```

## 2. Architekturanforderungen (ARC)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| ARC-001 | MUST | Monorepo mit pnpm und Turborepo; gemeinsame TypeScript-Konfiguration, strikter Modus. | 1 |
| ARC-002 | MUST | Cloud-Backend `apps/api` mit NestJS; Domänen als Module mit klaren Grenzen (kein Modul greift auf Tabellen eines anderen Moduls direkt zu, sondern über dessen Service). | 1 |
| ARC-003 | MUST | Hintergrundaufgaben über BullMQ/Redis in einem getrennten Worker-Prozess (gleiche Codebasis, anderer Einstiegspunkt). | 1 |
| ARC-004 | MUST | PostgreSQL mit Prisma ORM in der Cloud; Änderungen nur über versionierte Migrationen (DB-010). | 1 |
| ARC-005 | MUST | API-Verträge als OpenAPI aus dem Code erzeugt; Request/Response-Validierung mit Zod; gemeinsame Schemata in `packages/validation`. | 1 |
| ARC-006 | MUST | Echtzeit: WebSockets. Im Restaurant verteilt die Bridge Tisch-, Bon- und Verfügbarkeitsänderungen; in der Cloud bedient die API das Backoffice (Reservierungen live). | 2 |
| ARC-007 | MUST | `apps/local-bridge` ist pro Standort die maßgebliche Instanz für den laufenden Betrieb (offene Tische, Bestellungen, Belegnummern der Standort-Kreise, Druck) – siehe OFFLINE_STRATEGY.md. | 2 |
| ARC-008 | MUST | `local-bridge` mit NestJS (Standalone) und SQLite (WAL-Modus); gleiche Domänenlogik wie die Cloud über `packages/domain`. | 2 |
| ARC-009 | MUST | Geschäftslogik, die auf mehreren Ebenen rechnen muss (Preise, Steuern, Teilen, Rabatte, Kassensaldo), liegt einmalig in `packages/domain` als reine, seiteneffektfreie Funktionen; sie wird auf Gerät, Bridge und Cloud identisch verwendet. | 2 |
| ARC-010 | MUST | Tablets sind Thin Clients: Sie halten eine **Outbox** (unbestätigte Befehle) und einen **Lese-Cache** (Stammdaten, offene Tische), aber keine eigene fachliche Datenbank. | 2 |
| ARC-011 | MUST | POS-Technologie nach DEC-002 (Empfehlung React Native mit Expo; Alternative PWA). Die Oberfläche nutzt dieselben React-Komponentenprinzipien und Übersetzungen wie die Web-Apps. | 2 |
| ARC-012 | MUST | `apps/kitchen-display` als Web-App (React), wird von der Bridge im LAN ausgeliefert und läuft im Vollbild-Browser. | 5 |
| ARC-013 | MUST | `apps/admin-web` und `apps/reservation-web` mit Next.js, React, Tailwind CSS und zugänglichen Komponenten (shadcn/ui auf Basis von Radix). | 1/4 |
| ARC-014 | MUST | Externe Dienste nur hinter eigenen Schnittstellen in `packages/integrations`: `PaymentProvider`, `NotificationProvider`, `CaptchaVerifier`, `FileScanner`, `FiscalAdapter`, `ObjectStorage`. | 1 |
| ARC-015 | MUST | `FiscalAdapter` mit Leer-Implementierung, damit eine eventuelle Fiskalisierungspflicht (Q-LEG-01) ohne Umbau ergänzt werden kann. | 3 |
| ARC-016 | MUST | Mandantenkontext wird pro Anfrage aus dem Token bestimmt und zwingend an die Datenzugriffsschicht übergeben (SEC-024). | 1 |
| ARC-017 | MUST | Jede Anfrage trägt eine Korrelations-ID, die durch API, Worker, Bridge und Logs weitergereicht wird. | 1 |
| ARC-018 | MUST | Strukturierte Logs (JSON) mit Redaktion sensibler Felder (SEC-012); Fehler-Monitoring mit Sentry oder vergleichbar (MON-*). | 1 |
| ARC-019 | MUST | Konfiguration über Umgebungsvariablen, beim Start mit Zod validiert; Start bricht bei fehlender/ungültiger Konfiguration ab. | 1 |
| ARC-020 | MUST | Jede Bibliothek wird vor Aufnahme auf aktive Pflege und Lizenz geprüft und in `docs/compliance/licenses.md` eingetragen. | 1 |
| ARC-021 | MUST | Sync-Protokoll und öffentliche API sind versioniert; Cloud unterstützt die aktuelle und die vorherige Bridge-/App-Version. | 2 |
| ARC-022 | SHOULD | Container-Images für `api`, `worker`, `admin-web`, `reservation-web`; die Bridge wird als signiertes Paket bzw. Container für den Mini-PC ausgeliefert (OPS-007). | 1/2 |
| ARC-023 | OUT_OF_SCOPE | Microservices, Kubernetes, Event-Bus-Infrastruktur (Kafka o. Ä.). Ein modularer Monolith genügt für den Umfang. | – |

## 3. Repository-Struktur

```
apps/
  api/               NestJS: REST, WebSocket, Sync, Webhooks (+ Worker-Einstiegspunkt)
  admin-web/         Next.js Backoffice
  reservation-web/   Next.js Widget, Gutscheinshop, Self-Service-Links, Gruppenanfrage
  pos-app/           POS (Name je nach DEC-002: pos-app = React Native, pos-web = PWA)
  kitchen-display/   React-Web-App für KDS
  local-bridge/      NestJS + SQLite, Druck-Spooler, LAN-Echtzeit, Sync

packages/
  domain/            reine Geschäftslogik (Preise, Steuern, Teilen, Kasse, Zustandsautomaten)  [neu, DEC-004]
  database/          Prisma-Schema, Migrationen, Seeds (nur synthetisch)
  ui/                gemeinsame UI-Komponenten
  auth/              Token, Hashing, Sitzungen, Geräteschlüssel
  permissions/       Permission-Katalog, Prüf-Funktionen, Rollen-Vorlagen
  validation/        Zod-Schemata (API, Sync-Ereignisse, Konfiguration)
  tax-engine/        Steuerermittlung (nutzt domain)
  pricing-engine/    Preisermittlung (nutzt domain)
  receipt-engine/    Beleg-Layout, Belegdaten-Snapshot, FiscalAdapter
  printing/          ESC/POS-Rendering, Druckaufträge
  offline-sync/      Outbox, Journal, Sync-Protokoll, Konfliktregeln
  integrations/      Provider-Schnittstellen + Implementierungen + Simulatoren
  translations/      Übersetzungsdateien fr/de/en/lb, Typisierung der Schlüssel
  shared-types/      gemeinsame Typen
  test-utils/        Fabriken für synthetische Testdaten, Simulatoren, Hilfen

docs/                diese Dokumente + architecture/, api/, database/, operations/, security/,
                     compliance/, testing/, user-guides/
infrastructure/
  docker/  deployment/  backups/  monitoring/
```

Abweichungen zur Vorgabe: `packages/domain` zusätzlich (DEC-004); `apps/pos-app` statt
`apps/pos-web`, falls DEC-002 auf React Native fällt. Die Pakete `tax-engine` und
`pricing-engine` bleiben als dünne Fassaden, damit die vorgegebene Struktur erhalten
bleibt; die Rechenregeln liegen in `domain`.

## 4. Verantwortung je Komponente

| Komponente | Verantwortet | Verantwortet nicht |
|---|---|---|
| api | Stammdaten, Reservierungen, Gäste, Gutschein-/Anzahlungs-Ledger, Online-Belege, Archiv aller Belege, Berichte, Exporte, Auth, Webhooks | Druck, LAN-Echtzeit |
| worker | Benachrichtigungen, PDF, Exporte, Aufbewahrungsjobs, Erinnerungen, Abgleich mit Zahlungsanbieter, Backup-Prüfung | Benutzeranfragen |
| local-bridge | Offene Bestellungen, Tischstatus, Standort-Belegnummern, Kassensitzungen, Z-Bericht des Tages, Druckwarteschlange, LAN-Verteilung, Sync | Stammdatenpflege, Berichte über den Tag hinaus |
| POS | Bedienung, Outbox, Lese-Cache, Terminal-Ansteuerung über Cloud | eigene Nummernvergabe, eigene Berechnung abweichend von `domain` |
| KDS | Anzeige, Statuswechsel | – |
| admin-web | Backoffice (nur online) | Kassenfunktionen |
| reservation-web | öffentliche Abläufe | interne Daten |

## 5. Wichtige Abläufe (Kurzfassung)

| Ablauf | Weg | Details |
|---|---|---|
| Bestellung senden | POS → Bridge → Drucker/KDS → (Sync) Cloud | OFFLINE_STRATEGY.md §4, PRINTING_STRATEGY.md |
| Barzahlung + Rechnung | POS → Bridge (Nummer, Kassenbuchung, Druck) → Sync | ACCOUNTING_REQUIREMENTS.md |
| Kartenzahlung | POS → Bridge → Cloud → Zahlungsanbieter → Terminal; Webhook → Cloud → Bridge → POS | PAYMENT_STRATEGY.md §3 |
| Online-Reservierung | Gast → reservation-web → api; Bestätigung über worker; Bridge erhält die Tagesliste | RESERVATION_RULES.md |
| Online-Gutschein | Gast → reservation-web → api → Hosted Checkout → Webhook → Cloud-Beleg + Ledger + PDF | PAYMENT_STRATEGY.md §6 |
| Bericht/Export | admin-web → api → worker → Objektspeicher | ACCOUNTING_REQUIREMENTS.md |

## 6. Technologie-Übersicht

| Ebene | Technologie | Bemerkung |
|---|---|---|
| Sprache | TypeScript (strikt) | überall |
| Backend | NestJS | API, Worker, Bridge |
| Datenbank Cloud | PostgreSQL + Prisma | RLS zusätzlich (SEC-024) |
| Datenbank Bridge | SQLite (WAL) | Zugriff über Prisma (SQLite-Provider) oder schlanke SQL-Schicht – Entscheidung DEC-005 in Phase 2 |
| Queue/Cache | Redis + BullMQ | |
| Web | Next.js, React, Tailwind, shadcn/ui | |
| POS | React Native (Expo) oder PWA | DEC-002 |
| Validierung | Zod | |
| Tests | Vitest, Playwright | TEST_STRATEGY.md |
| Monitoring | Sentry oder vergleichbar + Metriken/Uptime | DEPLOYMENT.md |
| CI/CD | GitHub Actions | |
| Container | Docker | |

Konkrete Bibliotheksversionen werden erst bei Einführung festgelegt (ARC-020).
