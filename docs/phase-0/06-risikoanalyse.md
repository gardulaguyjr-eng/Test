# BOHO OS – Phase 0: Risikoanalyse

Bewertung: Eintrittswahrscheinlichkeit (W) und Auswirkung (A) jeweils 1–5;
Risiko = W × A. ≥ 15 = kritisch.

| ID | Risiko | W | A | R | Gegenmaßnahme |
|---|---|---|---|---|---|
| R1 | **Umfang:** Das Vorhaben entspricht zwei kommerziellen Produkten; Gefahr, dass nichts vollständig fertig wird. | 5 | 5 | 25 | Strikte Phasen, MVP je Phase, Ablösung modulweise (zuerst Kasse **oder** Reservierung), Parallelbetrieb, harte Abnahmekriterien. |
| R2 | **Rechtliche Anforderungen an Kassen/Rechnungen** in Luxemburg unklar oder ändern sich (Fiskalisierung, E-Rechnung). | 3 | 5 | 15 | F-LEG-1/2/7 vor Phase 3 schriftlich klären; Fiskal-Schnittstelle (E-7); Fiduciaire nimmt Belege und Export ab. |
| R3 | **Offline-Synchronisation** fehlerhaft → doppelte oder verlorene Bestellungen/Zahlungen. | 4 | 5 | 20 | Ereignis-Outbox mit Idempotenz, append-only Finanzdaten, Bridge als LAN-Hub, umfangreiche Chaos-/Offline-Tests ab Phase 2, Phase 7 nur Härtung. |
| R4 | **Lückenlose Rechnungsnummern** bei Ausfall der Bridge oder mehreren Geräten. | 3 | 5 | 15 | Nummernvergabe nur durch Bridge; Notfall-Gerätekreis nur mit Freigabe (F-LEG-5); Lückenprüfung als automatischer Test und täglicher Job. |
| R5 | **Kartenzahlung offline** nicht möglich (Terminal/Anbieter braucht Internet). | 4 | 3 | 12 | Klar kommunizieren; LTE-Backup-Router; Barzahlung bzw. spätere Kartenzahlung („offene Rechnung") als Notfallprozess. |
| R6 | **Zahlung erfolgreich, Antwort verloren** → Doppelbelastung oder fehlende Zuordnung. | 3 | 5 | 15 | Idempotenzschlüssel beim Anbieter, Statusabfrage vor Neuversuch, Webhook-Deduplizierung, Abgleichbericht Anbieter ↔ BOHO OS täglich. |
| R7 | **Gutschein/Anzahlung offline doppelt eingelöst.** | 2 | 4 | 8 | Einlösung braucht Bridge (lokales Ledger) bzw. Cloud; offline nur mit Betragslimit und Kennzeichnung; Sperre nach Einlösung. |
| R8 | **Tenant-Datenleck** durch fehlenden Filter. | 2 | 5 | 10 | RLS + Anwendungsfilter + Negativtests in CI. |
| R9 | **Sicherheitsvorfall** (Kontoübernahme, Token-Diebstahl, Schwachstelle in Abhängigkeit). | 3 | 5 | 15 | 2FA, kurze Tokens, Gerätewiderruf, Dependency-Scanning, Security-Review in Phase 8, minimale Rechte. |
| R10 | **iPad/PWA-Speicherverlust** führt zu verlorenen Offline-Daten. | 3 | 4 | 12 | E-1 (native App) oder strikte Bridge-Pflicht; Daten verlassen Gerät so schnell wie möglich Richtung Bridge. |
| R11 | **Druckerprobleme** (Papier leer, aus, IP geändert) → Bons gehen verloren. | 4 | 4 | 16 | Druckwarteschlange mit Status, Fallback-Drucker, Alarm auf POS/KDS, feste IPs/DHCP-Reservierung. |
| R12 | **Ausfall der local-bridge** (Hardware). | 2 | 5 | 10 | USV, Watchdog, dokumentierter Austausch, Notfallmodus Einzelgerät, optional zweite Bridge (Standby) später. |
| R13 | **Datenmigration** aus Lightspeed/Zenchef unvollständig (insb. Einwilligungsnachweise, offene Gutscheine). | 3 | 4 | 12 | Früh Exporte anfordern (F-MIG-*); Probeimporte in Staging; Abgleich von Summen (Gutscheinverbindlichkeit). |
| R14 | **Verlust von Online-Reservierungskanälen** (Google/Portale) nach Zenchef-Kündigung. | 3 | 4 | 12 | F-MIG-4 klären, bevor Zenchef gekündigt wird. |
| R15 | **Betrieb und Wartung** nach Fertigstellung ungeklärt (wer reagiert nachts/am Wochenende?). | 4 | 4 | 16 | F-TEC-3; Betriebsdokumentation; Monitoring mit Alarmierung; Wartungsvertrag. |
| R16 | **Steuerberechnung/Rundung** weicht von Erwartung des Fiduciaire ab. | 3 | 4 | 12 | Steuer-Engine mit Testfällen, die der Fiduciaire freigibt; Berechnung in `packages/domain` einheitlich auf allen Ebenen. |
| R17 | **Gleichzeitige Bearbeitung** (zwei Kellner, online + intern) erzeugt inkonsistente Zustände. | 4 | 3 | 12 | Optimistische Sperren, Ereignisse statt Überschreiben, Konfliktliste. |
| R18 | **DSGVO-Verstoß** (Allergien = Gesundheitsdaten, Marketing ohne Einwilligung). | 2 | 5 | 10 | Getrennte, verschlüsselte Speicherung, Zugriffsprotokoll, Einwilligungsnachweis, Aufbewahrungsjobs, Prüfung durch Datenschutzberater. |
| R19 | **Backups nicht wiederherstellbar.** | 2 | 5 | 10 | Automatisierter Restore-Test (wöchentlich in isolierte Umgebung), Alarm bei Fehlschlag. |
| R20 | **Bibliotheken veralten** oder ändern Lizenz. | 3 | 2 | 6 | Lizenzliste, Renovate/Dependabot, wenige Abhängigkeiten, Abstraktion externer Dienste. |
| R21 | **Performance** auf älteren Tablets oder schwachem WLAN (Terrasse/Garten). | 3 | 3 | 9 | WLAN-Ausleuchtung prüfen (F-HW-5), lokale Verarbeitung, Lasttests. |
| R22 | **Akzeptanz durch Personal** (Umgewöhnung von Lightspeed). | 3 | 3 | 9 | Frühe Tests mit Personal in Staging, Schulungsmodus, Benutzerhandbuch. |

## Kritische Szenarien → zugeordnete Tests

| # | Szenario | Abgedeckt in Phase | Testart |
|---|---|---|---|
| 1 | Internet fällt während Bestellung aus | 2 (Basis), 7 | Offline-E2E mit Netzwerk-Simulation |
| 2 | Doppelter Tipp auf „Bezahlen" | 3 | Unit + E2E, Idempotenz |
| 3 | Zahlungsanbieter antwortet verspätet | 3 | Simulator mit Verzögerung |
| 4 | Zahlung erfolgreich, Gerät ohne Antwort | 3 | Simulator „Antwort verwerfen" + Statusabgleich |
| 5 | Küchendrucker aus | 2 | Druck-Simulator, Fallback, Alarm |
| 6 | Webhook mehrfach | 3 | API-Test Deduplizierung |
| 7 | Zwei Mitarbeiter am selben Tisch | 2 | Nebenläufigkeitstest |
| 8 | Tisch wird während Teilzahlung verschoben | 3 | Integrationstest |
| 9 | Rechnungskorrektur nach Tagesabschluss | 3 | Gutschrift im neuen Geschäftstag, Z-Bericht unverändert |
| 10 | Gutscheineinlösung doppelt gesendet | 3 | Idempotenz Ledger |
| 11 | Reservierung gleichzeitig online/intern geändert | 4 | Versionskonflikt-Test |
| 12 | Migration schlägt fehl | 1 | Migrationstest mit Rollback/Backup |
| 13 | Backup auf neuem Server wiederherstellen | 1 (Basis), 8 | automatisierter Restore-Test |
