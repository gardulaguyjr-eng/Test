# BOHO OS – Phase 0: Systemarchitektur und Datenfluss

## 1. Architekturübersicht

```mermaid
flowchart TB
  subgraph Internet["Öffentliches Internet"]
    Guest["Gast (Browser/Handy)"]
    PSP["Zahlungsanbieter (PCI-DSS)\nHosted Checkout · Terminal-API · Webhooks"]
    Mail["E-Mail / SMS-Anbieter"]
  end

  subgraph Cloud["Cloud (EU) – getrennte Umgebungen: dev · test/staging · prod"]
    RW["reservation-web (Next.js)\nWidget · Gutscheinshop · Änderungslinks"]
    AW["admin-web (Next.js)\nBackoffice"]
    API["api (NestJS)\nREST + OpenAPI · WebSocket-Gateway\nAuth · Permissions · Domänenmodule"]
    JOBS["Worker (NestJS + BullMQ)\nBenachrichtigungen · PDF · Exporte · Webhooks · Sync-Verarbeitung"]
    PG[("PostgreSQL\nRow-Level-Security je tenantId")]
    RD[("Redis\nQueues · Rate Limits · Pub/Sub")]
    OBJ[("Objektspeicher\nPDFs · Uploads · Exporte")]
    BK[("Backup-Speicher\nanderer Anbieter/Ort, verschlüsselt")]
    MON["Monitoring/Alerting\nSentry · Metriken · Uptime"]
  end

  subgraph Restaurant["Restaurant BOHO – lokales Netzwerk (Betriebs-VLAN)"]
    BR["local-bridge (Mini-PC + USV)\nLokale DB (SQLite) · Nummernvergabe · Echtzeit-Hub\nDruck-Spooler (ESC/POS) · Sync-Outbox"]
    POS1["POS-Tablet 1..n\nLokale SQLite + Outbox"]
    KDS["Kitchen Display 1..n"]
    PR["Bondrucker (ESC/POS, TCP 9100)\nBar · Küche · kalt · Dessert · Pass · Kasse"]
    TERM["Kartenterminal(s)"]
    DRAWER["Kassenschublade"]
  end

  Guest --> RW
  RW --> API
  AW --> API
  API --> PG
  API --> RD
  JOBS --> RD
  JOBS --> PG
  JOBS --> OBJ
  JOBS --> Mail
  API <--> PSP
  PSP -- Webhooks --> API
  PG -. "Backups (WAL + täglich voll)" .-> BK
  API -.-> MON
  BR -.-> MON

  BR <== "Sync (HTTPS, mTLS/Geräteschlüssel, idempotent)" ==> API
  POS1 <== "LAN: WebSocket + HTTP" ==> BR
  KDS <== "LAN: WebSocket" ==> BR
  BR --> PR
  PR --> DRAWER
  POS1 <-. "Anbieter-API (Cloud oder LAN)" .-> TERM
  TERM <-.-> PSP
```

### 1.1 Komponenten und Verantwortung

| Komponente | Technologie | Verantwortung |
|---|---|---|
| `apps/api` | NestJS, Prisma, Zod, OpenAPI | Einzige Schreibinstanz in der Cloud. Domänenmodule, Auth, Permissions, Audit, Sync-Endpunkte, Webhooks. |
| Worker (im `api`-Paket oder eigene App) | NestJS + BullMQ | Asynchrone Aufgaben: Benachrichtigungen, PDF-Erzeugung, Exporte, Webhook-Verarbeitung, Erinnerungen, Verfall, Backups-Prüfung. |
| `apps/admin-web` | Next.js, React, Tailwind, shadcn/ui | Backoffice für Owner, Manager, Accounting, Host. Nur online. |
| `apps/reservation-web` | Next.js (SSR/ISR) | Öffentliches Widget + Gutscheinshop + Self-Service-Links. Mehrsprachig, WCAG 2.1 AA. |
| `apps/pos-web` → Entscheidung E-1 | React Native (Expo) **oder** PWA | Kassenoberfläche auf iPad/Android. Lokale SQLite, Outbox, spricht primär mit der Bridge. |
| `apps/kitchen-display` | React (Web), vom Bridge ausgeliefert | Stations-Bildschirme im LAN, robust gegen Neustart. |
| `apps/local-bridge` | Node.js/TypeScript (NestJS-Standalone oder schlanker Fastify-Dienst), SQLite | Lokale Wahrheit während des Service: Tischstatus, offene Bestellungen, Rechnungsnummern, Druck, Echtzeit-Verteilung, Sync zur Cloud. |
| PostgreSQL | verwaltet (managed) | Zentrale Daten. RLS als zweite Verteidigungslinie für Tenant-Isolation. |
| Redis | verwaltet | BullMQ-Queues, Rate Limiting, WebSocket-Pub/Sub zwischen API-Instanzen. |

### 1.2 Zentrale Architekturentscheidungen (Vorschläge, zur Freigabe)

**E-1: POS als React-Native-App (Expo) statt PWA – Begründung erforderlich, da Stack beide erlaubt**

| Kriterium | PWA | React Native (Expo) |
|---|---|---|
| Lokale SQLite | nur über WASM/OPFS; iOS kann Website-Speicher bei Platzmangel/Inaktivität löschen | native SQLite, dauerhaft |
| Hintergrundbetrieb, Wiederaufnahme | eingeschränkt (iOS) | gut |
| Kartenterminal-SDKs | meist nur Cloud-API möglich | Cloud-API und native SDKs (LAN/Bluetooth/Tap-to-Pay) |
| Kiosk-/Geführter Zugriff | Safari-abhängig | App-Pinning / Geführter Zugriff |
| Verteilung | URL | App Store / MDM / interne Verteilung |
| Entwicklungsaufwand | geringer | höher (aber Code-Teilung mit React möglich) |

**Empfehlung:** React Native mit Expo für den POS. Grund: Offline-Datenhaltung auf
iPad ist mit einer PWA nicht verlässlich garantiert, und das verletzt Regel 15.
Folge: Prisma läuft nicht auf dem Gerät; dort wird ein schlanker SQLite-Zugriff
(z. B. Drizzle oder handgeschriebenes SQL) verwendet. Gemeinsame Typen und Zod-
Schemata kommen aus `packages/shared-types` und `packages/validation`.
Der Ordner würde `apps/pos-app` statt `apps/pos-web` heißen. **Nicht ohne Ihre
Freigabe geändert.**

**E-2: Lokale Bridge ist während des Service die „Quelle der Wahrheit" für den Standort**

Nur Geräte-lokale Offline-Daten reichen nicht: Fällt das Internet aus, müssen
Kellner A und Kellner B trotzdem denselben Tischstatus sehen, und Rechnungsnummern
müssen lückenlos bleiben. Die Bridge koordiniert das im LAN, die Cloud bleibt
langfristig führend (Archiv, Berichte, Reservierungen, Stammdaten).

| Datenart | Führend während Service | Führend langfristig |
|---|---|---|
| Stammdaten (Artikel, Preise, Steuern, Tischplan, Benutzer, Rechte) | Cloud → Bridge (lesend vor Ort) | Cloud |
| Offene Tische, Bestellungen, Bons, Kassensitzung | Bridge | Cloud (nach Sync) |
| Rechnungen, Zahlungen, Stornos | Bridge vergibt Nummer, Cloud archiviert | Cloud (append-only) |
| Reservierungen | Cloud (online) / Bridge-Kopie heutiger Reservierungen bei Ausfall | Cloud |
| Gutschein-/Anzahlungs-Ledger | Cloud (Einlösung offline nur mit Risiko-Limit, siehe R7) | Cloud |

**E-3: Synchronisation als Ereignis-Outbox mit Idempotenz**

- Jede schreibende Aktion erhält auf dem erzeugenden Gerät eine **UUIDv7** und einen
  **Idempotenzschlüssel**. Wiederholte Übertragung derselben Aktion hat keine Wirkung.
- Geräte → Bridge → Cloud übertragen **Befehle/Ereignisse** (z. B. `OrderLineAdded`,
  `PaymentRecorded`), nicht ganze Datensätze.
- Finanzielle Ereignisse sind **append-only** und daher konfliktfrei; Korrekturen
  sind neue Ereignisse.
- Veränderliche Objekte (Tischplan, Reservierung, Gast) tragen eine **Versionsnummer**
  (optimistische Sperre). Konflikte werden nach dokumentierten Regeln aufgelöst oder
  in einer **Konfliktliste** zur manuellen Entscheidung angezeigt – nie stillschweigend
  überschrieben.
- Reihenfolge: Pro Gerät monotone Sequenznummer + Hybrid Logical Clock für die
  globale Ordnung.

**E-4: Mandantentrennung doppelt**

1. Anwendungsebene: Jede Anfrage trägt den Mandanten aus dem Token; Repository-Schicht
   setzt `tenantId` zwingend (keine Abfrage ohne Mandant).
2. Datenbankebene: PostgreSQL Row-Level-Security mit `SET LOCAL app.tenant_id` pro
   Transaktion. Automatisierte Tests versuchen gezielt mandantenübergreifende Zugriffe.

**E-5: Audit-Log und Finanzdaten technisch unveränderbar**

- Eigene DB-Rolle für die Anwendung ohne `UPDATE`/`DELETE` auf Finanz- und Audit-
  Tabellen; zusätzlich Trigger, die Änderungen ablehnen.
- Audit-Einträge mit **Hash-Kette** (Hash des vorherigen Eintrags je Mandant), damit
  nachträgliche Manipulation erkennbar ist.

**E-6: Kartenzahlung nur semi-integriert**

Der POS sendet nur Betrag + Referenz an den Zahlungsanbieter; die Karte wird
ausschließlich am Terminal bzw. auf der gehosteten Zahlungsseite verarbeitet.
BOHO OS speichert nur Anbieter-Referenzen, Status, Betrag, ggf. Kartenmarke und
die letzten 4 Ziffern, **falls der Anbieter diese liefert und Sie das wünschen**.

**E-7: Fiskal-Schnittstelle vorsehen**

Ein Paket `packages/fiscal` (oder Teil von `receipt-engine`) mit einer leeren
„No-op"-Implementierung, damit eine eventuell künftige Fiskalisierungspflicht
(Frage F-LEG-1) ohne Umbau ergänzt werden kann.

### 1.3 Abweichungen/Ergänzungen zum vorgegebenen Stack (zur Freigabe)

| Punkt | Vorschlag | Begründung |
|---|---|---|
| POS | React Native (Expo) statt PWA | siehe E-1 |
| Geräte-DB-Zugriff | Drizzle ORM oder reines SQL auf SQLite (Gerät/Bridge) | Prisma ist für React Native nicht geeignet; Prisma bleibt für die Cloud-DB |
| Zusätzliches Paket | `packages/fiscal` | siehe E-7 |
| Zusätzliches Paket | `packages/domain` (reine Geschäftslogik: Bestellung, Rechnung, Teilen) | dieselbe Logik muss auf Gerät, Bridge und Cloud **identisch** rechnen |
| PDF | serverseitig (z. B. Playwright-Rendering von HTML-Vorlagen oder eine PDF-Bibliothek) | Auswahl in Phase 3 nach Wartungs- und Lizenzprüfung |

Bibliotheken werden erst bei Einführung auf aktive Pflege und Lizenz geprüft und in
`docs/compliance/licenses.md` dokumentiert (Regeln 29, 30).

### 1.4 Umgebungen

| Umgebung | Zweck | Daten | Zahlungsanbieter |
|---|---|---|---|
| local | Entwicklung (Docker Compose) | generierte Testdaten | Simulator |
| ci | automatisierte Tests | pro Lauf frisch erzeugt | Simulator |
| staging | Abnahme durch Betreiber | synthetische Daten | Sandbox des Anbieters |
| production | Betrieb | echte Daten | Live |

Getrennte Datenbanken, getrennte Secrets, getrennte Domains, getrennte
Zahlungsanbieter-Konten. Produktionsdaten werden nie in andere Umgebungen kopiert.

## 2. Datenflussdiagramme

### 2.1 Bestellung → Küchenbon (online und offline identisch im LAN)

```mermaid
sequenceDiagram
  autonumber
  participant P as POS-Tablet
  participant B as local-bridge
  participant D as Bondrucker
  participant K as KDS
  participant C as Cloud-API

  P->>P: Aktion lokal speichern (SQLite, UUIDv7, Idempotenzschlüssel)
  P->>B: Befehl "Bestellung senden" (LAN)
  B->>B: Validieren, Version prüfen, persistieren
  B-->>P: Bestätigung + neue Tischversion
  B-->>P: Broadcast Tischstatus an alle Geräte
  B->>D: Bon je Station (ESC/POS), Druckjob in Warteschlange
  D-->>B: Erfolg / Fehler → Wiederholung / Fallback-Drucker
  B->>K: Bon an Station
  B->>C: Ereignisse in Sync-Outbox (sofort oder bei Wiederverbindung)
  C-->>B: Quittung je Ereignis-ID (idempotent)
```

### 2.2 Kartenzahlung mit Schutz gegen Doppelbuchung

```mermaid
sequenceDiagram
  autonumber
  participant P as POS
  participant B as local-bridge
  participant C as Cloud-API
  participant S as Zahlungsanbieter
  participant T as Terminal

  P->>B: PaymentIntent anlegen (Idempotenzschlüssel, Betrag, Rechnung)
  B->>C: PaymentIntent weiterleiten
  C->>S: createPayment(Betrag, Referenz, Idempotency-Key)
  S->>T: Betrag an Terminal
  T-->>S: Karte → Autorisierung
  S-->>C: Webhook payment.succeeded (mehrfach möglich → dedupliziert)
  C-->>B: Status SUCCEEDED
  B-->>P: Zahlung bestätigt
  Note over P,C: Antwort geht verloren → POS fragt mit derselben Referenz getPaymentStatus() ab,<br/>statt neu zu belasten. Doppelter Tipp auf "Bezahlen" → gleicher Idempotenzschlüssel.
```

### 2.3 Online-Reservierung mit Anzahlung

```mermaid
sequenceDiagram
  autonumber
  participant G as Gast
  participant R as reservation-web
  participant C as Cloud-API
  participant S as Zahlungsanbieter
  participant J as Worker
  participant B as local-bridge

  G->>R: Datum, Uhrzeit, Personen, Bereich
  R->>C: Verfügbarkeit (Captcha-Token)
  C-->>R: freie Zeiten
  G->>R: Kontaktdaten, Einwilligungen
  R->>C: Reservierung "PENDING_DEPOSIT" (Halt mit Ablaufzeit)
  C->>S: Hosted Checkout erzeugen
  G->>S: Zahlung (Kartendaten nur beim Anbieter)
  S-->>C: Webhook (dedupliziert)
  C->>C: Reservierung CONFIRMED, Anzahlung im Ledger
  C->>J: Bestätigung + ICS + Änderungslink
  J-->>G: E-Mail / SMS
  C-->>B: Tagesreservierungen aktualisiert (Push/Sync)
```

### 2.4 Synchronisation nach Internetausfall

```mermaid
flowchart LR
  A["Gerät-Outbox\n(Ereignisse mit ID + Seq)"] -->|LAN| B["Bridge-Journal\n(append-only)"]
  B -->|"Batch, sortiert nach Seq/HLC"| C["Cloud /sync/push"]
  C --> D{"Ereignis-ID\nbekannt?"}
  D -- ja --> E["Quittung ohne Wirkung"]
  D -- nein --> F{"Versionskonflikt?"}
  F -- nein --> G["Anwenden + Quittung"]
  F -- "ja, Regel vorhanden" --> H["Automatisch auflösen + Audit"]
  F -- "ja, keine Regel" --> I["Konfliktliste im Backoffice"]
  C2["Cloud /sync/pull\n(Stammdaten, Reservierungen)"] --> B
```

### 2.5 Bericht und Fiduciaire-Export

```mermaid
flowchart LR
  E["Unveränderliche Grunddaten\n(Rechnungen, Positionen, Zahlungen,\nKassenbuchungen, Ledger)"] --> Q["Berichtsabfragen\n(deterministisch, versioniert)"]
  Q --> R1["Berichte im Backoffice"]
  Q --> X["Export-Job (Worker)"]
  X --> F["CSV / XLSX / PDF\n+ Prüfsumme + Formatversion"]
  F --> O[("Objektspeicher")]
  X --> AU["Audit: Export erstellt durch …"]
```
