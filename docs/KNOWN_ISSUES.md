# Bekannte Fehler und Einschränkungen

Stand: Ende Phase 1 (2026-12-19). Kein Eintrag ist ein Fehler in einer abgenommenen Funktion, der Daten
verfälscht. Die Einträge sind Einschränkungen, offene Abhängigkeiten oder bewusst verschobene Punkte.

## Einschränkungen in Phase 1

| ID | Bereich | Beschreibung | Auswirkung | Geplante Lösung |
|---|---|---|---|---|
| K-01 | Sicherheit (AUTH-002) | Die lokale Liste häufiger Passwörter ist klein (einige Dutzend Einträge plus Sequenz-/Wiederholungsprüfung). | Schwache, aber seltene Passwörter mit ≥ 12 Zeichen werden nicht erkannt. | Größere, lizenzrechtlich geprüfte Liste (≥ 100 000 Einträge, gefiltert auf ≥ 12 Zeichen) in Phase 2. |
| K-02 | Benachrichtigungen | Es ist kein E-Mail-Anbieter angebunden (Entscheidung offen, NOT-001). Der Entwicklungs-Provider versendet nichts und schreibt wegen des abgeschalteten Nest-Loggers auch keine Logzeile. | „Passwort vergessen“ und der Hinweis auf neue Geräte (AUTH-018) funktionieren nur in den automatisierten Tests (In-Memory-Provider), nicht manuell. Zurücksetzen erfolgt bis dahin durch einen Owner (Benutzer deaktivieren/neu anlegen) oder per Seed. | E-Mail-Anbieter mit Phase 4; bis dahin Logzeile über pino (Phase 2). |
| K-03 | Betrieb (BAK-002/004/005, MON-001/002/010/011/012, OPS-002/004/005) | Ohne Hosting-Entscheidung (Q-TEC-01) und Alarmkanäle (Q-TEC-06) fehlen: WAL-Archivierung, getrennter unveränderlicher Backup-Speicher, externe Verfügbarkeitsprüfung, zentrale Logs, Alarmierung, Deploy-Stufen. | Die Testumgebung (Staging) existiert noch nicht. Backups und Restore-Test laufen lokal und in CI. | Mit der Hosting-Entscheidung, spätestens vor Phase 2-Abnahme für Staging. |
| K-04 | Benutzerverwaltung | Ein Benutzer, der bereits Mitglied eines anderen Mandanten ist, kann nicht per E-Mail zu einem weiteren Mandanten eingeladen werden (`USER_EMAIL_TAKEN`). | Für BOHO mit einem Mandanten ohne Bedeutung. | Einladungsablauf mit Bestätigung durch den Benutzer, wenn ein zweiter Mandant hinzukommt. |
| K-05 | 2FA | Für Rollen ohne 2FA-Pflicht (z. B. ACCOUNTING) gibt es noch keinen Weg, 2FA freiwillig einzurichten (DEC-017 empfiehlt es). | Kein Sicherheitsrisiko gegenüber dem Soll; Komfortfunktion fehlt. | Selbstbedienungsseite „Sicherheit“ im Backoffice, Phase 2. |
| K-06 | Sitzungen | Rufen zwei Browser-Tabs gleichzeitig `/auth/refresh` auf, gilt das als Wiederverwendung und die Sitzung wird widerrufen. Das Backoffice bündelt Refresh-Aufrufe innerhalb eines Tabs, nicht tabübergreifend. | Seltene Abmeldung bei mehreren gleichzeitig offenen Tabs nach Ablauf des Access Tokens. | Kurze Toleranz für das unmittelbar vorherige Token (z. B. 10 s) mit Audit, Phase 2. |
| K-07 | Plattform | Kein Notfallzugang („Break-glass“) für SUPER_ADMIN, falls der 2FA-Faktor verloren geht und keine Wiederherstellungscodes vorliegen. | Wiederherstellung nur per Datenbankeingriff durch den Betreiber. | Dokumentiertes Notfallverfahren mit Vier-Augen-Prinzip (SEC-018), Phase 8. |
| K-08 | Monitoring | Sentry ist vorbereitet (`SENTRY_DSN`), aber nicht angebunden; keine Alarmregeln. | Fehler sind nur in den Logs sichtbar. | Mit Hosting (K-03). |
| K-09 | Backoffice (ARC-013) | Eigene schlanke Komponenten statt shadcn/ui (DEC-047). Funktionsumfang nur lesend plus Entsperren/Sitzungen; Benutzer, Rollen und Mitarbeiter werden in Phase 1 über die API verwaltet (OpenAPI), noch nicht über Formulare. | Verwaltung erfordert API-Aufrufe (z. B. mit einem HTTP-Client). | Formulare mit shadcn/ui in Phase 2. |
| K-10 | Container | Das API-Image enthält alle Workspace-Abhängigkeiten inkl. Entwicklungswerkzeugen (ca. 1,9 GB). | Größere Images, größere Angriffsfläche. | Produktions-Image nur mit Laufzeitabhängigkeiten (Phase 8, SEC/OPS). |
| K-11 | Repository (Q-TEC-04) | Entwicklung im Repository `gardulaguyjr-eng/Test` statt einem eigenen privaten Repository `boho-os` (DEC-042). | Keine. | Umzug nach Entscheidung, mit Historie. |
| K-12 | Übersetzungen (I18N-002) | `lb.json` enthält nur wenige Platzhaltertexte; luxemburgische Texte liefert laut Anforderung der Betreiber. | Backoffice verwendet LB nicht (nur FR/DE/EN). | Texte vom Betreiber vor Phase 4. |
| K-13 | Offene Entscheidungen | Die Entscheidungen DEC-001…DEC-040 haben weiterhin den Status PROPOSED. Phase 1 hängt von keiner davon ab. | Keine für Phase 1. | Bestätigung durch den Betreiber vor Phase 2 (insbesondere DEC-002 Kassen-Technologie, DEC-023 Reihenfolge). |

## Einschränkungen in Phase 2 (laufend)

| ID | Bereich | Einschränkung | Auswirkung | Geplante Lösung |
|---|---|---|---|---|
| K-14 | Backoffice (CAT-006, CAT-016) | Menü-Slots und POS-Tastenlayouts werden über die API gepflegt; das Backoffice zeigt Menüs nur an und hat noch keine Layout-Seite. | Menüs und Layouts erfordern API-Aufrufe. | Layout-Editor mit der Kassenoberfläche (Modul 2.10), Menü-Editor im Backoffice spätestens dort. |
| K-15 | Katalog (CAT-013, CAT-016) | ~~Produktionsstation je Artikel und Bereichspreise/-layouts fehlen.~~ **Behoben mit Modul 2.3.** | – | – |
| K-16 | Katalog (CAT-014, CAT-015) | „Offene Artikel nur mit `order.price.override`“ und „Preisänderungen gelten nur für neue Positionen“ greifen erst mit der Bestell-Domäne. | Noch keine Bestellungen. | Modul 2.7 (Preis wird bei Erfassung in die Position kopiert). |
| K-17 | Backoffice (ARC-013) | Weiterhin eigene, zugängliche Tailwind-Komponenten statt shadcn/ui (DEC-055). | Keine funktionale Auswirkung. | Neubewertung mit der Kassenoberfläche (Modul 2.10). |
| K-18 | API-Dokumentation | `docs/api/openapi.json` wiederholt das Fehlerschema in jeder Antwort (≈ 560 KB). | Größere Datei, kein funktionaler Nachteil. | Fehlerschema als wiederverwendete Komponente, Modul 2.12. |

## Behobene Fehler während Phase 1 (Auszug)

| Fehler | Ursache | Behebung |
|---|---|---|
| Fehlerhafte Migration hinterließ Teilzustand | `prisma migrate deploy` ist nicht transaktional | `BEGIN/COMMIT` je Migration + Test (DEC-043) |
| API startete mit `tsx` nicht (stiller Abbruch) | esbuild erzeugt keine Decorator-Metadaten; Nest-Logger abgeschaltet | explizites `@Inject()` + Test; Startfehler werden ausgegeben |
| Backoffice: API-Adresse beim Build festgeschrieben | Next.js `rewrites()` | Weiterleitung zur Laufzeit in `src/proxy.ts` (DEC-049) |
| Backoffice-CSP mit `unsafe-inline` für Skripte | statische Header | Nonce-CSP je Anfrage + E2E-Test (SEC-004) |
| Request-Logs ohne Statuscode | Serializer von pino-http | eigener `res`-Serializer (nur Statuscode, keine Header) |
| Schwachstellen in transitiven Paketen (`effect`, `semver`) | Upstream nicht aktualisiert | Overrides innerhalb der Hauptversion (DEC-051) |
| K-19 | Druck (PRT-012, PRT-018) | Persistente Warteschlange, Testseite vom POS und Druckstatus laufen auf der Bridge (Modul 2.8). Im Backoffice gibt es weiter nur die Vorschau der Testseite; Druckstatus und echter Testdruck aus dem Backoffice brauchen den Abgleich mit der Cloud. | Druckstatus nur im Restaurant sichtbar. | Modul 2.9. |
| K-20 | Tischplan-Editor (TBL-002) | Größe und Drehung werden im Formular geändert, nicht durch Ziehen an Griffen; kein Rückgängig außer „Verschiebungen verwerfen“. | Etwas mehr Klicks beim Einrichten. | Bei Bedarf nach Rückmeldung aus der Abnahme. |
| K-21 | Tischplan (TBL-005) | Der Plan zeigt nur die Einrichtung, noch keinen Live-Status (frei/belegt/reserviert). | Kein Betriebsstatus im Backoffice. | Mit Bestellungen und Kassenoberfläche (Module 2.7, 2.10). |
| K-22 | Virenprüfung (SEC-011) | In Entwicklung und CI prüft ein Testscanner (erkennt die EICAR-Testsignatur); der ClamAV-Adapter ist nur gegen einen nachgebildeten Dienst getestet. Staging und Produktion verlangen `FILE_SCANNER=clamav` (sonst startet die API nicht). | Keine echte Virenprüfung außerhalb von Staging/Produktion. | ClamAV-Container mit der Hosting-Entscheidung (Q-TEC-01); Test gegen echten Dienst in Staging. |
| K-23 | Dateiablage | Dateien liegen im lokalen Dateisystem (`FILE_STORAGE_DIR`); S3-kompatible Ablage und deren Sicherung fehlen. | Für mehrere API-Instanzen ungeeignet. | Nach Hosting-Entscheidung (Q-TEC-01). |
| K-24 | Katalog-Import (GEN-008) | Import/Export umfasst einfache Artikel und offene Artikel mit Preisen; Menüs, Varianten, Modifier und Kassenlayouts werden nicht übertragen. Ein Import kann Artikel nicht archivieren. | Diese Daten weiter im Backoffice pflegen. | Erweiterung, sobald die Lightspeed-Exportdatei vorliegt (DEC-053). |
| K-25 | Logos | Logo-Uploads sind möglich, werden aber noch nirgends verwendet. | Keine. | Belege (Phase 3) und Widget (Phase 4). |
| K-26 | Probelauf Migration (MIG-007) | Der Abgleichbericht ist vorhanden; ein Probelauf mit echten Lightspeed-Daten auf Staging fehlt. | Keine. | Nach Hosting-Entscheidung und Lieferung der Exportdatei. |
| K-27 | Drucker-Hardware (R2-4) | Getestet nur gegen den Simulator. Die `ESC t`-Nummern folgen Epson; die Abschluss-Probe `GS r 1` und die Statusabfrage `DLE EOT 2` sind bei manchen kompatiblen Modellen nicht oder anders umgesetzt. | Auf unbekannten Modellen ggf. falsche Zeichen oder „Ausgang unbekannt“ (dann gekennzeichnete Doppeldrucke). | Test mit den echten BOHO-Druckern vor der Abnahme (Q-HW-02); Einstellung „ohne Statusabfrage“ ist vorhanden. |
| K-28 | Bonsprache | ~~Sprache je Station~~ **behoben in Modul 2.8**: Stationen haben eine eigene Bonsprache (Stammdaten), sonst gilt die Standardsprache des Standorts. Die Einstellung im Backoffice folgt mit dem Stammdaten-Export (Modul 2.9). | – | Modul 2.9 (Backoffice-Feld). |
| K-30 | Bestell-Domäne | Bestellungen laufen auf der Bridge und werden in die Cloud übertragen (Modul 2.9), haben aber noch keine Oberfläche. | Nur über die LAN-Schnittstelle und Tests bedienbar. | Modul 2.10 (POS). |
| K-31 | Preis-Snapshot und Zeit | **Behoben in Modul 2.8**: Die Bridge prüft Preis, Preisliste, Steuerklasse, Station, Verfügbarkeit und Modifier gegen den Katalog und setzt die fachliche Zeit. Offen: Aufpreise der Menü-Slots werden noch nicht gegen den Katalog geprüft (Slots fehlen im Stammdaten-Schnappschuss). | Menü-Aufpreise vertrauen dem Gerät. | Modul 2.10 (mit der Menüauswahl am POS). |
| K-32 | Bestellabschluss | Bezahlen und Schließen einer Bestellung sowie Tischstatus „reserviert“ fehlen. | Planmäßig. | Phase 3 bzw. Phase 4. |
| K-33 | Bridge ↔ Cloud | **Behoben in Modul 2.9**: Stammdaten kommen aus der Cloud; Journal, Audit und „ausverkauft“ werden übertragen. | – | – |
| K-34 | Bridge-Betrieb | Kein Container, kein Installationsskript, keine Sicherung der SQLite-Datei, kein Zertifikats-Rollout. | Nur Entwicklungsbetrieb. | Modul 2.11. |
| K-35 | Bridge-Anmeldung | PIN-Fehlversuche werden je Mitarbeiter gesperrt (5 Versuche), nicht zusätzlich je Gerät begrenzt. Gerätetoken und Sitzungen liegen im Speicher; nach einem Neustart melden sich Geräte und Mitarbeiter neu an. | Gering (Gerät muss gekoppelt sein). | Bewertung in Phase 8 (Sicherheitsprüfung). |
| K-36 | Abgleich: Konflikte | Eine Abweichung zwischen Bridge und Cloud hält den Journal-Upload an und erscheint in der Konfliktliste; „geklärt“ ist nur eine dokumentierte Markierung. Die eigentliche Behebung (z. B. Bridge aus Cloud-Stand und Geräte-Outboxen neu aufbauen) ist noch Handarbeit. | Upload steht bis zur Behebung; der Betrieb im Restaurant läuft weiter. | Phase 7 (OFF-009, OFF-016). |
| K-37 | Abgleich: Nachspielen in der Cloud | Die Cloud hält den nachgespielten Zustand je Standort im Speicher und baut ihn nach einem Neustart aus allen Ereignissen neu auf. Die Dauer wächst mit der Zahl der Ereignisse. | Bei vielen Ereignissen langsamerer erster Upload nach einem Neustart. | Phase 7 (Zwischenstände/Snapshots). |
| K-38 | Bridge koppeln | Die Bridge wird wie ein Kassengerät mit Kopplungscode gekoppelt; Erzeugen des Schlüssels und Ablage der Datei geschehen noch von Hand. | Nur Entwicklungsbetrieb. | Modul 2.11 (Installationsskript). |
| K-29 | Codepage CP858 | Œ/œ und Ÿ fehlen in CP858 und werden als „OE“, „oe“, „Y“ gedruckt (z. B. „OEuf“). | Nur Schreibweise. | CP1252 wählen, wenn das Druckermodell sie kennt. |
