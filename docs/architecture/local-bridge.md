# Local Bridge (Modul 2.8)

Stand: 2026-12-21. Anforderungen: ARC-006…008, OFF-002, 005, 017, 019, 023, 026, AUTH-013/014/016,
PERM-005/007, AUD-006, SEC-003, PRT-004/005/006/011/012/018, CAT-012, NFR-003.
Code: `apps/local-bridge`.

## 1. Aufgabe

Die Bridge ist pro Standort die maßgebliche Instanz für den laufenden Betrieb (ARC-007). Sie läuft im
Restaurant, arbeitet ohne Internet weiter und ist für Tablets und Drucker über das LAN erreichbar.

```mermaid
flowchart LR
  subgraph Restaurant-LAN
    T1[Tablet A] -- HTTPS /lan/v1 --> B[Local Bridge]
    T2[Tablet B] -- HTTPS /lan/v1 --> B
    B -- WebSocket: Änderungen --> T1 & T2
    B -- TCP 9100 ESC/POS --> P1[Küchendrucker]
    B -- TCP 9100 --> P2[Bardrucker]
    B --- DB[(SQLite WAL)]
  end
  B -. Modul 2.9: Journal hoch, Stammdaten runter .-> C[Cloud]
```

## 2. Aufbau

| Teil | Datei | Inhalt |
|---|---|---|
| Speicher | `src/store/database.ts` | SQLite (better-sqlite3), WAL, `synchronous = FULL`, versionierte Migrationen (`PRAGMA user_version`); Journal und Audit per Trigger append-only |
| Kern | `src/core/bridge.ts` | Geräte- und PIN-Anmeldung, Rechte-Schnappschuss, Befehle mit Journal, Freigabe, Ausverkauft, Druck |
| Katalogprüfung | `src/core/catalog-check.ts` | prüft Tische, Verfügbarkeit, Preis, Preisliste, Steuerklasse, Station, Modifier gegen die Stammdaten |
| Druck | `src/print/routing.ts`, `src/print/spooler.ts` | Route Station → Drucker (Bereichsrouten vorrangig), Einzel-/Sammelbon, persistente Warteschlange mit Wiederholung und Ersatzdrucker |
| LAN | `src/http/*` | NestJS-Controller `/lan/v1`, WebSocket `/lan/v1/ws`, Security-Header, Größenlimit |
| Start | `src/main.ts`, `src/config.ts` | Konfiguration über Umgebungsvariablen, TLS-Pflicht außerhalb Entwicklung/Test |

## 3. Ablauf eines Befehls

1. Gerät meldet sich mit signierter Behauptung an (`POST /device/token`, Ed25519, Zielgruppe
   `boho-bridge:<Standort>`, Replay-Schutz) und erhält ein Gerätetoken (15 min).
2. Mitarbeiter meldet sich mit PIN an (`POST /session/pin`); Sperre nach 5 Fehlversuchen, auch offline.
   Sitzung endet nach 60 s ohne Aktion (AUTH-016).
3. `POST /commands` mit Befehl und optional `approval` (PIN einer berechtigten Person, gilt für genau diesen
   Befehl, PERM-005).
4. Die Bridge prüft: Duplikat (Journal oder gespeicherte Ablehnung) → Schema → Gerät und Mitarbeiter
   passen zur Sitzung → Freigabe-PIN → setzt die fachliche Zeit (OFF-019; Abweichung > 2 min wird gemeldet)
   → Katalogprüfung → Domäne (`applyCommand`).
5. Angenommen: Journal-Eintrag, Druckaufträge und Audit in **einer** Transaktion, dauerhaft geschrieben,
   bevor das Gerät die Antwort erhält (OFF-017, NFR-003). Danach Broadcast über WebSocket.
6. Schlägt das Schreiben fehl, wird nichts bestätigt und der Zustand aus der Datenbank neu aufgebaut.

## 4. Rechte offline

Die Stammdaten der Cloud enthalten je Mitarbeiter PIN-Hash (Argon2id) und Rechte (Rollenvorlagen mit
Einschränkungen). Die Bridge prüft damit dieselben Rechte wie online (OFF-026, PERM-007). Ohne
Cloud-Kontakt gilt der Schnappschuss 72 Stunden (einstellbar); danach melden sich nur Rollen mit
`offline.extended` an (AUTH-014).

## 5. Druck

- Ein Auftrag je Bon, Drucker und Teil (bei Einzelbon), ID deterministisch: eine Befehlswiederholung legt
  keine doppelten Aufträge an.
- Gerendert wird erst beim Versuch: Nach unbekanntem Ausgang (oder Absturz während des Sendens) steht
  „WIEDERHOLUNG – ggf. doppelt“ oben (PRT-011).
- Nach 3 Fehlschlägen sofort auf den Ersatzdrucker der Station, Alarm über WebSocket (`print.status`).
- Druckstatus je Drucker (`GET /printers`): Warteschlange, letzter Erfolg, letzter Fehler (PRT-018).
- Versuche werden in `print_attempts` protokolliert; Aufträge bleiben als Druckprotokoll erhalten (PRT-020).

## 6. LAN-Endpunkte

| Endpunkt | Zugang |
|---|---|
| `GET /lan/v1/health` | öffentlich, nur Status, „eingerichtet ja/nein“, Selbstprüfung `ready` (Modul 2.11) und Uhrzeit der Bridge |
| `GET /lan/v1/metrics` | eigenes Metrik-Token `BRIDGE_METRICS_TOKEN` (≥ 32 Zeichen, zeitkonstanter Vergleich); ohne Konfiguration 404; Prometheus-Format ohne Personendaten (Modul 2.11) |
| `POST /lan/v1/device/token` | signierte Gerätebehauptung |
| `POST /lan/v1/device/pair` | öffentlich, Kopplungscode wird an die Cloud weitergereicht; 10 Versuche/Minute (Modul 2.10) |
| `GET /lan/v1/catalog` | Gerätetoken; Katalog ohne PIN-Hashes, Geräteschlüssel und Druckeradressen (Modul 2.10) |
| `GET /` und statische Dateien | Kassen-App aus `BRIDGE_POS_DIR` mit strenger CSP (Modul 2.10) |
| `GET /lan/v1/staff`, `POST /lan/v1/session/pin`, `GET /lan/v1/state`, `POST /lan/v1/session/logout` | Gerätetoken |
| `POST /lan/v1/commands`, `GET /lan/v1/printers`, `POST /lan/v1/printers/:id/test`, `POST /lan/v1/sold-out` | Gerätetoken und PIN-Sitzung; Recht je Aktion |
| `WS /lan/v1/ws` | Gerätetoken als Subprotokoll (nicht in der URL) |

## 7. Abgleich mit der Cloud (Modul 2.9)

Umgesetzt in `src/sync/` (Ablauf: `docs/architecture/orders-and-sync.md` §6). Konfiguration:

| Variable | Bedeutung |
|---|---|
| `BRIDGE_CLOUD_URL` | Basis-URL der API (`…/api/v1`); außerhalb von Entwicklung/Test Pflicht und nur HTTPS |
| `BRIDGE_DEVICE_ID` | Geräte-ID der gekoppelten Bridge (Gerätetyp BRIDGE) |
| `BRIDGE_DEVICE_KEY_FILE` | privater Ed25519-Schlüssel (PKCS#8-PEM); nur auf der Bridge, nie in Git |
| `BRIDGE_SYNC_INTERVAL_SECONDS` | Abstand der Durchläufe (Standard 5 s; nach Fehlern exponentiell bis 60 s) |
| `BRIDGE_POS_DIR` | Verzeichnis der gebauten Kassen-App (`apps/pos-web/dist`); ohne Angabe keine Oberfläche (Modul 2.10) |

Stammdaten aus einer Datei (`BRIDGE_MASTER_DATA_FILE`) bleiben für Entwicklung und Test möglich, in Produktion
verboten. Der Rechte-Schnappschuss gilt ab dem letzten Cloud-Kontakt 72 Stunden (AUTH-014).

## 8. Betrieb (Modul 2.11)

- **Sicherung (BAK-008):** `SnapshotService` (`src/ops/snapshots.ts`) erstellt beim Start und danach stündlich
  (`BRIDGE_SNAPSHOT_INTERVAL_MINUTES`) eine Online-Kopie der SQLite-Datei nach `BRIDGE_BACKUP_DIR`
  (zweiter Datenträger), setzt sie in den Rollback-Journal-Modus, prüft sie (`integrity_check`,
  Schemaversion, Journalstand), legt eine SHA-256-Datei daneben und benennt erst dann atomar um. Es bleiben
  `BRIDGE_SNAPSHOT_KEEP` (48) Stände. Außerhalb von Entwicklung/Test ist `BRIDGE_BACKUP_DIR` Pflicht.
- **Selbstprüfung (OPS-007):** `src/ops/self-check.ts` – Datenbank (`quick_check`), Stammdaten, Journal
  geladen, Druckdienst läuft, letzte Sicherung ≤ 2 h. Ergebnis als `ready` in `/lan/v1/health`; der
  Container-Healthcheck (`src/ops/healthcheck.ts`) und `update.sh` warten darauf.
- **Metriken (MON-004…007):** `src/ops/metrics.ts`, Abruf über `/lan/v1/metrics` mit eigenem Token.
- **Image und Skripte:** `infrastructure/docker/bridge.Dockerfile`, `infrastructure/bridge/install.sh`,
  `update.sh`; Anleitung `docs/operations/bridge-installation.md`.
