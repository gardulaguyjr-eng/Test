# Kassen-App `apps/pos-web` (Modul 2.10)

Installierbare Web-App für Tablets (DEC-052), gebaut mit Vite und React als statische Dateien
(DEC-061). Die Local Bridge liefert sie im Restaurant aus; die App spricht ausschließlich mit der
Bridge (`/lan/v1`), nie direkt mit der Cloud.

```mermaid
flowchart LR
  subgraph Tablet
    UI[React-Oberfläche] --> C[PosController]
    C --> O[(Warteschlange\nIndexedDB)]
    C --> K[(Geräteschlüssel\nIndexedDB, nicht exportierbar)]
    C --> V[vorläufige Anzeige\nDomänenlogik]
  end
  C -- HTTPS /lan/v1 --> B[Local Bridge]
  B -- WebSocket /lan/v1/ws --> C
  B -- Abgleich --> Cloud[(Cloud)]
```

## 1. Bausteine

| Baustein | Datei | Aufgabe |
|---|---|---|
| Geräteschlüssel | `src/core/device-key.ts` | Ed25519 über WebCrypto, privater Schlüssel nicht exportierbar; Gerätebehauptung (JWT, 60 s) für die Bridge |
| Bridge-Client | `src/core/bridge-client.ts` | Gerätetoken nur im Speicher, Uhrabgleich über `health`, einmalige Neuanmeldung nach Bridge-Neustart, `NetworkError` bei Ausfall, WebSocket mit Wiederaufbau (0,5–10 s) |
| Warteschlange | `src/core/outbox.ts` | jeder Befehl wird erst gespeichert, dann in Reihenfolge gesendet (OFF-003); angenommene bleiben bis zur Cloud-Quittung (OFF-004), abgelehnte bis zur Bestätigung |
| Vorläufige Anzeige | `src/core/view.ts` | bestätigter Zustand der Bridge + ausstehende Befehle, mit `applyCommand` aus `@boho/domain` (ARC-011); Vorprüfung erkennt Freigabebedarf |
| Katalogsicht | `src/core/catalog.ts` | Anzeigenamen je Sprache, Kategorien, Preise und Verfügbarkeit mit derselben Logik wie die Bridge; baut den Positions-Snapshot |
| Steuerung | `src/core/controller.ts` | Kopplung, PIN-Anmeldung, Befehle, Manager-Freigabe, Neuladen nach Echtzeitnachrichten, Widerruf |
| Oberfläche | `src/ui/*` | Einrichtung, PIN-Anmeldung, Tischplan, Bestellung, Modifier-Dialog, Storno, Freigabe, Statusleiste, Warteschlange |

## 2. Abläufe

- **Kopplung (AUTH-010):** Das Tablet erzeugt seinen Schlüssel und sendet Kopplungscode und
  öffentlichen Schlüssel an `POST /lan/v1/device/pair`. Die Bridge reicht beides an die Cloud weiter,
  prüft den Standort und lädt die Stammdaten neu. Ohne Cloud ist keine Kopplung möglich.
- **Anmeldung:** Gerätebehauptung → Gerätetoken (15 Minuten); danach Mitarbeiter mit PIN (AUTH-013).
  Die Sitzung endet nach Inaktivität (Standard 60 s, an der Bridge eingestellt); die App meldet zur
  selben Zeit ab.
- **Befehl:** Die App erzeugt eine UUIDv7, prüft vorab mit der Domänenlogik, speichert in der
  Warteschlange und sendet. Die Bridge prüft maßgeblich (Rechte, Katalog, Preis, Zeit). Ein Doppeltipp
  erzeugt keinen zweiten Befehl (gesperrte Schaltflächen, eindeutige `eventId`, NFR-007).
- **Manager-Freigabe (POS-016):** Meldet die Vorprüfung oder die Bridge `APPROVAL_REQUIRED`, wählt
  eine andere berechtigte Person sich aus und gibt ihre PIN ein. Dieser Befehl wird direkt gesendet und
  nie mit der fremden PIN gespeichert.
- **Bridge nicht erreichbar:** Befehle bleiben auf dem Gerät und erscheinen sofort in der Anzeige; die
  Statusleiste zeigt „n en attente“. Nach Neuladen des Tablets ist die Warteschlange noch da. Sobald die
  Bridge antwortet, gehen die Befehle in Reihenfolge hinaus; Wiederholungen sind dank Duplikaterkennung
  gefahrlos.
- **Widerruf (AUTH-012):** Lehnt die Bridge das Gerät ab, löscht die App ihre Identität und zeigt die
  Einrichtung.

## 3. Sicherheit

- Strenge Content-Security-Policy der Bridge: nur eigene Skripte und Stile, keine Inline-Skripte,
  Verbindungen nur zur Bridge (`POS_CSP` in `apps/local-bridge/src/http/app.ts`).
- Der Katalog für Tablets enthält keine PIN-Hashes, Geräteschlüssel oder Druckeradressen.
- PINs werden nie gespeichert; die Sitzung liegt nur im Speicher.
- Der Service Worker hält nur die App-Hülle vor, nie Betriebsdaten (`/lan/`).

## 4. Entwicklung und Tests

```bash
pnpm --filter @boho/pos-web build          # statischer Build nach apps/pos-web/dist
pnpm --filter @boho/local-bridge demo      # Demo-Bridge auf Port 8443 mit fiktivem Testrestaurant
# Browser: http://127.0.0.1:8443 – Kopplungscode DEMO-0001; PINs der Testpersonen in
# apps/local-bridge/src/test/fixtures.ts (nur Testdaten)
pnpm --filter @boho/pos-web test           # Unit-Tests (TST-051)
pnpm --filter @boho/pos-web test:e2e       # Browser-Tests gegen die Demo-Bridge (TST-051)
```

`pnpm --filter @boho/pos-web dev` startet Vite mit Weiterleitung von `/lan` an eine Bridge auf Port 8443.

Einschränkungen: `docs/KNOWN_ISSUES.md` K-39 bis K-43.
