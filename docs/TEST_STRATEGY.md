# BOHO OS – Teststrategie

Stand: 2026-12-19 · Status: **Entwurf**

## 1. Grundsätze

- Keine Phase ist fertig ohne grüne automatisierte Tests und bestandene Abnahmekriterien (ROADMAP.md).
- Tests verwenden **nur synthetische Daten** aus `packages/test-utils` – nie Produktionsdaten.
- Externe Dienste werden in automatisierten Tests durch Simulatoren ersetzt
  (Zahlung, E-Mail/SMS, Drucker, Captcha); gegen Sandboxen der Anbieter läuft eine
  getrennte, manuell ausgelöste Suite in Staging.
- Zeit ist in Tests steuerbar (Uhr als Abhängigkeit), damit Geschäftstag, Sommerzeit,
  Fristen und Timer reproduzierbar geprüft werden.

## 2. Anforderungen an Tests (TST)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| TST-001 | MUST | Jeder Test nennt die abgedeckten Anforderungs-IDs im Namen, Format `[ID]`, z. B. `[INV-004]`. | 1 |
| TST-002 | MUST | CI erzeugt eine Rückverfolgbarkeitsmatrix (ID → Tests → Ergebnis) als `docs/testing/traceability.md` und als CI-Artefakt; Build schlägt fehl, wenn eine MUST-Anforderung einer als abgeschlossen markierten Phase keinen Test hat. Ausnahmen (z. B. reine Dokumentationsanforderungen) sind in `docs/testing/traceability-exceptions.md` begründet. | 1 |
| TST-003 | MUST | Commits und Pull Requests nennen die betroffenen IDs (`Refs: …`); ein CI-Check warnt bei fehlender Angabe. | 1 |
| TST-004 | MUST | Unit-Tests für `packages/domain` mit Tabellentests; Zielabdeckung ≥ 90 % Zweige für `domain`, `tax-engine`, `pricing-engine`, `offline-sync`. | 1–7 |
| TST-005 | MUST | Integrationstests gegen echtes PostgreSQL und Redis (Container in CI). | 1 |
| TST-006 | MUST | API-Tests für jeden Endpunkt: gültige Anfrage, ungültige Eingabe, fehlende Authentifizierung, fehlende Berechtigung, fremder Mandant. | 1 |
| TST-007 | MUST | Datenbanktests: RLS-Isolation, append-only (UPDATE/DELETE schlagen fehl), Eindeutigkeit der Belegnummern, Lückenlosigkeit unter Nebenläufigkeit. | 1/3 |
| TST-008 | MUST | Migrationstests: jede Migration auf leerer DB und auf DB mit Daten des vorherigen Stands; fehlerhafte Migration bricht ohne Teilzustand ab (Szenario 12). | 1 |
| TST-009 | MUST | End-to-End-Tests mit Playwright für admin-web, reservation-web, KDS und (bei PWA) POS; bei React Native zusätzlich E2E auf Emulator/Simulator für Kernabläufe. | 2 |
| TST-010 | MUST | Offline-Tests: Netzwerk zwischen Bridge und Cloud wird in der Testumgebung getrennt/wiederhergestellt; Endzustand in der Cloud muss einer Referenz entsprechen. | 2 |
| TST-011 | MUST | Synchronisationstests: doppelte, verspätete, umsortierte und verlorene Nachrichten auf allen Strecken (Gerät ↔ Bridge ↔ Cloud). | 2 |
| TST-012 | MUST | Chaos-Suite: ≥ 1 000 zufällig erzeugte Abläufe mit Neustarts, Netzwerkfehlern, Doppelsendungen; feste Zufallssaat zur Reproduktion. | 7 |
| TST-013 | MUST | Drucktests gegen den Druck-Simulator (PRT-025) und Snapshot-Tests der gerenderten Bons/Belege. | 2 |
| TST-014 | MUST | Zahlungssimulationen über den Simulator-Anbieter (PAY-003). | 3 |
| TST-015 | MUST | Backup-Wiederherstellungstest automatisiert (wöchentlich in Staging, BAK-007). | 1 |
| TST-016 | MUST | Lasttests (z. B. k6) für Spitzenlast nach NFR-014 vor jeder Abnahme ab Phase 4 und vollständig in Phase 8. | 4/8 |
| TST-017 | MUST | Sicherheitstests: statische Analyse, Abhängigkeits-Scan, Secret-Scan in jeder CI; dynamischer Scan (DAST) gegen Staging ab Phase 4; Log-Redaktionstest (SEC-012). | 1/4 |
| TST-018 | MUST | Barrierefreiheitstests (axe-core) für reservation-web in CI. | 4 |
| TST-019 | MUST | Übersetzungsprüfung: fest codierte Texte und fehlende Schlüssel lassen CI scheitern (I18N-003). | 1 |
| TST-020 | MUST | Doppelter Tipp auf „Bezahlen“ erzeugt genau eine Zahlung (Szenario 2). | 3 |
| TST-021 | MUST | Verspätete Antwort des Zahlungsanbieters: kein zweiter Versuch, Status sichtbar (Szenario 3). | 3 |
| TST-022 | MUST | Zahlung erfolgreich, Antwort verloren: Statusabfrage, Beleg wird korrekt abgeschlossen (Szenario 4). | 3 |
| TST-023 | MUST | Mehrfacher/vertauschter Webhook wird genau einmal verarbeitet (Szenario 6). | 3 |
| TST-024 | MUST | Tischverschiebung während Teilzahlung: Zahlungen bleiben an der Bestellung (Szenario 8). | 3 |
| TST-025 | MUST | Korrektur nach Tagesabschluss im neuen Geschäftstag, Z-Bericht unverändert (Szenario 9). | 3 |
| TST-026 | MUST | Doppelt gesendete Gutscheineinlösung bucht genau einmal (Szenario 10). | 3 |
| TST-027 | MUST | Gleichzeitige Reservierungsänderung online/intern führt zum Versionskonflikt (Szenario 11). | 4 |
| TST-030 | MUST | Bon-/Beleg-Snapshot-Tests (PRT-024). | 2 |
| TST-040 | MUST | Testkatalog Tischzuweisung (≥ 30 Fälle, RES-060…064). | 4 |
| TST-041 | MUST | Steuer-Testkatalog, vom Fiduciaire freigegeben (TAX-011). | 3 |
| TST-042 | MUST | Testkatalog Preisermittlung (≥ 50 Fälle, CAT-006/009/010). | 2 |
| TST-043 | MUST | Katalog-API und Backoffice: Integrationstests je Endpunkt (Anlage, Version, Archiv, Eindeutigkeit, Menü-, Steuer- und Preisregeln, Verlauf) und ein E2E-Ablauf (CAT-*, TAX-001/002, GEN-007). | 2 |
| TST-044 | MUST | Tischplan, Stationen und Drucker: Integrationstests (Eindeutigkeit, Standortregeln, Kombinationen, Editor-Speicherung mit Versionen, Routen, Ersatzdrucker, Archivsperren, Verknüpfung mit Katalog) und ein E2E-Ablauf (TBL-001…004, PRT-001/005/006/007/016/017/019/021, CAT-013). | 2 |
| TST-045 | MUST | Uploads und Katalog-Import/-Export: Inhaltserkennung, Größenlimit, Virenfund (EICAR), Scanner-Ausfall, sichere Auslieferung, Artikelbild; Import-Vorschau ohne Änderung, Übernahme alles oder nichts, veraltete Vorschau, Fehlerprotokoll, Idempotenz, Export → Import unverändert, CSV und XLSX, Formel-Injektion; RLS/CHECKs der neuen Tabellen; E2E-Ablauf (SEC-011, GEN-008, CAT-019, MIG-007, MIG-008). | 2 |
| TST-047 | MUST | Bestell-Domäne und Sync-Protokoll: Befehle, Konfliktregeln, Rechte mit Freigabe, Küchenbon-Entwürfe, Befehlsschema, Journal-Idempotenz, Outbox, Replikation (POS-001…022, TBL-005…007, OFF-003…008, OFF-021). | 2 |
| TST-048 | MUST | Local Bridge: Geräte- und PIN-Anmeldung, Rechte-Schnappschuss, Befehle mit Journal und fachlicher Zeit, Katalogprüfung, Freigabe, Ausverkauft, Druckwarteschlange mit Ersatzdrucker, LAN-API, WebSocket, TLS, Neustart (ARC-006…008, OFF-005, 017, 019, 023, AUTH-013/014/016, PERM-005, SEC-003, PRT-004…006, 011, 012, 018, CAT-012, NFR-003). | 2 |
| TST-049 | MUST | Abgleich Bridge ↔ Cloud: Stammdaten-Schnappschuss und Versionen, Upload idempotent und lückenlos, verlorene Antwort, Neustart, Lücke nach Wiederherstellung, Abweichung mit Konflikt und Klärung, Audit mit ursprünglichem Zeitpunkt, „ausverkauft“ nach fachlicher Zeit, Lebenszeichen und Übersicht, Gerätetyp BRIDGE, Konfiguration (OFF-004…010, OFF-021, AUD-006, CAT-012, MON-005…007, AUTH-011, AUTH-014). | 2 |
| TST-046 | MUST | Testseiten-Vorschau über die API und im Backoffice (Codepage, Papierbreite, Mandantentrennung, Berechtigung) (PRT-012, PRT-016, PRT-017). | 2 |
| TST-051 | MUST | Kassen-App: Katalogsicht (Namen, Kategorien, Preise, Verfügbarkeit, Positions-Snapshot), Geräteschlüssel und Gerätebehauptung, Bridge-Client (Token, Uhrabgleich, Wiederanmeldung, Netzwerkfehler), Warteschlange (dauerhaft, Reihenfolge, Neustart, Ablehnung, Wiederholung, Cloud-Quittung), vorläufige Anzeige, Formate; Bridge: Auslieferung mit CSP, Katalog ohne Geheimnisse, Kopplung; Browser-Tests gegen die Demo-Bridge mit zwei Tablets, Bridge-Ausfall mit Neuladen, Storno mit Freigabe, Sprache (ARC-010, ARC-011, OFF-003, OFF-004, OFF-010, POS-016, NFR-001, NFR-007, NFR-010, AUTH-010). | 2 |
| TST-052 | MUST | Betrieb der Bridge: stündliche Sicherung (Prüfsumme, `integrity_check`, Aufbewahrung, Fehlerzählung, eine Datei ohne -wal/-shm), Selbstprüfung (`ready`), Metriken (Prometheus-Format, keine Personendaten, eigenes Token, 404 ohne Token-Konfiguration), Konfigurationspflichten; `install.sh`/`update.sh` mit Ersatzbefehlen (Eingabeprüfung, Kopplung, Zertifikate, Rechte, Wartungsfenster inkl. über Mitternacht, Signatur, Sicherung vor Update, Rückkehr zur Vorversion); Rauchtest des Container-Images (schreibgeschützt, TLS, healthy, CSP, Metriken, erste Sicherung). | `apps/local-bridge/src/ops/ops.test.ts`, `infrastructure/bridge/test/scripts.test.sh`, `infrastructure/bridge/test/image-smoke.sh` |
| TST-053 | MUST | Gesamttests Phase 2: echte Bridge gegen echte API über gestörte Verbindung (Internetausfall, verlorene Anfragen und Antworten, doppelte, verspätete und umsortierte Uploads; deterministischer Zufall, Seed über `CHAOS_SEED`), danach Abgleich ohne Lücken, Dubletten oder Konflikte; Zielzeiten NFR-001…004 (p95) an Bridge, Kassen-App und Artikelsuche; Touch-Ziele ≥ 48 px (NFR-006). | `apps/api/src/bridge-chaos.int.test.ts`, `apps/api/src/catalog.int.test.ts`, `apps/pos-web/e2e/pos.spec.ts` |
| TST-054 | MUST | Beleglogik: Teilen nach Sitzplatz, Artikeln, Bruchteilen, gleichmäßig und nach Betrag mit exakter Summe je Steuerklasse (inkl. 2 000 zufälliger Teilungsfolgen), Belegzeilen, Steuerzusammenfassung, Gutschriften voll/teilweise, kanonisches JSON. | 3 |
| TST-055 | MUST | Zahlungs- und Kassenlogik: Zustandsautomat (nur vorwärts, veraltete Meldungen ignoriert, Widersprüche als Fehler), Deckung und Rest, Rückgeld und Trinkgeld, Erstattungsgrenze, Kassenbestand aus Bewegungen, Stückelung und Differenz, X-/Z-Berichtsinhalt reproduzierbar. | 3 |
| TST-056 | MUST | Kassenbefehle im Zustandsautomaten: Teilbelege und Sperren, Szenario 8, Gutschrift gegen Original-Prüfwert, Duplikat, Zwischenrechnung, Schulungsmodus, Kassensitzung, Idempotenz, deterministische Wiederholung; SHA-256 gegen node:crypto. | 3 |
| TST-057 | MUST | Belegdruck: Beleg, Duplikat, Zwischenrechnung, Kassenabschluss, Schubladenimpuls (ESC p) im Simulator. | 3 |
| TST-058 | MUST | Bridge: Verkauf mit Druck, unveränderliches Archiv und Kette über Neustart, gefälschter Stempel abgewiesen, Kassensitzung erforderlich, Take-away-Satz, Schulungsgerät, Rechte, Wiederholung als Duplikat, Migration 2 mit Sicherung; Cloud spielt Kassenbefehle identisch nach. | 3 |
| TST-059 | MUST | Finanzdaten in der Cloud: Kasseneinstellungen im Stammdatenexport, Kassen und Nummernkreise (Rechte, Audit, Präfix einmalig), Ableitung von Belegen, Zahlungen, Erstattungen, Kassensitzungen und -bewegungen aus dem Journal, Idempotenz, Archiv lesen, Integritätsprüfung (Lücke, Kettenbruch, veränderter Snapshot, Nachbildung), Mandantentrennung; Datenbank: nur anfügen, CHECK-Regeln. | 3 |
| TST-060 | MUST | Kartenzahlung: Start und Status nur vorwärts (Domäne), Koordinator der Bridge (Doppeltipp, verspätete und verlorene Antwort, offline, Neustart, Abbruch, Erstattung), Cloud-Routen (Idempotenz, Abweichung 409, Webhook-Signatur, Duplikat, Reihenfolge, fremder Mandant, Tagesabgleich, Anbieter fehlt), Datenbank-Schutz, Worker-Prüfung, Kartennummernfilter in API und Bridge. | 3 |
| TST-061 | MUST | Gutscheine: Code mit Prüfzeichen (Einzel- und Nachbarvertauschung), Ledger (Restwert nur aus Buchungen, Idempotenz, Verlängern, Storno, Erstattung, Sperre, Verbindlichkeit), Cloud-Routen (Import wiederholbar, Prüfung mit Sperre und Audit ohne Code, Rollengrenze, gleichzeitige Buchungen), Datenbank-Schutz (Vorzeichen, kein negativer Restwert, unveränderlich), Mandantentrennung; an der Kasse (3.6b): Einlösung idempotent mit Rückbuchung und Ausgleich, Verkauf mit Ausgabe je Einheit, Gutscheinbon, Nachholen ohne Internet, Katalogprüfung von Kennzeichen und Wertspanne. | 3 |
| TST-062 | MUST | Anzahlungen: Referenz mit Prüfzeichen, Ledger (Stand nur aus Buchungen, Eingang, Verrechnung, Rückbuchung, Erstattung, Aufhebung, Idempotenz, Stichtag), Cloud-Routen (Anlage idempotent, Rollengrenze der Erstattung, Audit ohne Personendaten), Datenbank-Schutz (Vorzeichen, Zahlungsart, kein negatives Guthaben, unveränderlich), Mandantentrennung; an der Kasse: Zahlungsart DEPOSIT, Verrechnung idempotent mit Rückbuchung nach Storno und Ausgleich, ohne Internet abgewiesen. | 3 |
| TST-063 | MUST | Firmenrechnung und PDF: Pflichtangaben der Belegvorlage (Aussteller und Kunde, keine Nummer bei Ablehnung), Belegsprache je Beleg (Archiv und Bon), Firmenkunden in der Cloud (Anlage, Berichtigung mit Version, Archivieren, Suche, Rechte, Mandantentrennung, kein Löschen, Audit ohne E-Mail und Notiz, Stammdaten der Bridge ohne Kontaktdaten), PDF (A4, deterministisch, Kopie gekennzeichnet, Sprache wählbar, Folgeseiten, nicht zwischengespeichert). | 3 |
| TST-050 | MUST | Abnahmetests je Phase als ausführbare Suite (`pnpm test:acceptance --phase N`). | 1–9 |

## 3. Testpyramide und Werkzeuge

| Ebene | Werkzeug | Läuft |
|---|---|---|
| Unit | Vitest | jede Änderung |
| Integration/API/DB | Vitest + Testcontainer (PostgreSQL, Redis) | jede Änderung |
| E2E Web | Playwright | jede Änderung (Kernabläufe), nächtlich (vollständig) |
| E2E POS (React Native) | Werkzeug nach DEC-002 (z. B. Detox oder Maestro, nach Pflege-/Lizenzprüfung) | nächtlich |
| Offline/Sync/Chaos | eigene Harness in `packages/test-utils` (Bridge + Cloud + simulierte Geräte) | jede Änderung (Kurzsuite), nächtlich (Chaos) |
| Last | k6 oder vergleichbar | vor Abnahme |
| Sicherheit | Abhängigkeits-, Secret-, Container-Scan, DAST | CI bzw. Staging |
| Barrierefreiheit | axe-core (Playwright) | CI |

Konkrete Werkzeuge werden bei Einführung auf Pflege und Lizenz geprüft (ARC-020).

## 4. Kritische Szenarien → Tests

| # | Szenario | Test-ID | Anforderungen | Phase |
|---|---|---|---|---|
| 1 | Internet fällt während einer Bestellung aus | TST-010 | OFF-001, OFF-003…006 | 2 |
| 2 | Kellner tippt zweimal auf „Bezahlen“ | TST-020 | PAY-006, POS-018 | 3 |
| 3 | Zahlungsanbieter antwortet verspätet | TST-021 | PAY-005, PAY-021 | 3 |
| 4 | Zahlung erfolgreich, Gerät erhält keine Antwort | TST-022 | PAY-007 | 3 |
| 5 | Küchenbondrucker ist ausgeschaltet | TST-013 | PRT-004, PRT-005, PRT-018 | 2 |
| 6 | Derselbe Webhook trifft mehrfach ein | TST-023 | PAY-008 | 3 |
| 7 | Zwei Mitarbeiter bearbeiten denselben Tisch | TST-011 | POS-019, OFF-008 | 2 |
| 8 | Tisch wird während einer Teilzahlung verschoben | TST-024 | TBL-007, PAY-009 | 3 |
| 9 | Rechnung wird nach Tagesabschluss korrigiert | TST-025 | INV-010, INV-012, CASH-012 | 3 |
| 10 | Gutscheineinlösung wird zweimal gesendet | TST-026 | VOU-018 | 3 |
| 11 | Reservierung gleichzeitig online und intern geändert | TST-027 | RES-050 | 4 |
| 12 | Datenbankmigration schlägt fehl | TST-008 | DB-010, OPS-004 | 1 |
| 13 | Backup muss auf neuem Server wiederhergestellt werden | TST-015 | BAK-007, DR-005 | 1/8 |

## 5. Testdaten

- Fabriken erzeugen Mandanten „Test-Restaurant A/B“, Tischpläne, Artikel, Gäste mit
  erfundenen Namen; Kontaktdaten aus reservierten Testbereichen (z. B. `example.com`).
- Ein Seed „BOHO-Demo“ bildet nur die **Struktur** von BOHO nach (Bereiche, Kapazitäten),
  nie echte Gäste- oder Umsatzdaten.
- Staging erhält nie Kopien aus Produktion (OPS-001).

## 6. Definition of Done je Änderung

1. Tests mit IDs vorhanden und grün.
2. Rückverfolgbarkeitsmatrix aktualisiert.
3. Doku und CHANGELOG aktualisiert.
4. Code-Review durch eine zweite Person (DEC-020) oder, solange nicht vorhanden, dokumentierte Selbstprüfung mit Checkliste.
