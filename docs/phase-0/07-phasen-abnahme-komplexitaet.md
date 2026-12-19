# BOHO OS – Phase 0: Entwicklungsphasen, Abnahmekriterien, Komplexität

## 1. Phasenplan

Allgemeine Abnahmebedingungen für **jede** Phase (Definition of Done):

- Alle automatisierten Tests der Phase grün in CI (Unit, Integration, API, E2E soweit zutreffend).
- Keine bekannte Schwachstelle mit Schweregrad hoch/kritisch in Abhängigkeiten.
- Migrationen vorwärts auf leerer DB und auf DB mit Daten der Vorphase getestet.
- Berechtigungstests: jeder neue Endpunkt mit „erlaubt" und „verweigert" getestet, inkl. Fremdmandant.
- Keine fest codierten sichtbaren Texte (automatische Prüfung), Übersetzungen FR/DE/EN vollständig.
- Audit-Einträge für alle sicherheits-/finanzrelevanten Aktionen der Phase getestet.
- Dokumentation aktualisiert (Änderungsprotokoll, API, Datenmodell, bekannte Einschränkungen).
- Lizenzliste aktualisiert.
- Abnahme-Demo in Staging durch den Betreiber; schriftliche Freigabe.

### Phase 0 – Analyse (dieses Dokument)

Ergebnis: Spezifikation, Fragen, Architektur, Datenmodell, Risiken.
**Abnahme:** Betreiber gibt frei; ⛔-Fragen beantwortet; Entscheidungen E-1 bis E-7 und D-* getroffen.

### Phase 1 – Fundament

Inhalt: Monorepo (pnpm, Turborepo), Docker-Entwicklungsumgebung, CI/CD, Prisma-
Schema-Kern (Tenant, Location, User, Membership, Role, Permission, Device, Session,
AuditLog, Setting, NumberSequence), Auth (Argon2id, Tokens, Rotation, 2FA,
Sperre, Rate Limit), Geräte-Registrierung, PIN-Wechsel, Permissions-Engine,
Übersetzungsgerüst, Admin-Web-Grundgerüst (Login, Benutzer, Rollen), OpenAPI,
Sentry/Logging mit Redaktion, Backup-Grundlage + erster Restore-Test.

**Abnahmekriterien:**
1. `pnpm install && pnpm test` läuft auf frischem Checkout; `docker compose up` startet API, DB, Redis, Admin-Web.
2. Login mit Passwort; 2FA für OWNER/MANAGER erzwungen; 5 Fehlversuche → Sperre (konfigurierbar); Test belegt.
3. Refresh-Token-Rotation: Wiederverwendung eines alten Refresh-Tokens widerruft die gesamte Token-Familie (Test).
4. Gerät registrieren, widerrufen → widerrufenes Gerät erhält 401 (Test).
5. Jede Permission aus dem Katalog hat mindestens einen positiven und einen negativen API-Test.
6. Zugriff auf Daten eines zweiten Test-Mandanten schlägt in App-Schicht **und** bei direkter DB-Abfrage mit Anwendungsrolle fehl (RLS-Test).
7. `UPDATE`/`DELETE` auf `AuditLog` mit Anwendungsrolle schlägt fehl; Hash-Kette wird von einem Prüfskript validiert.
8. Keine Secrets im Repository (Secret-Scan in CI).
9. Backup erstellt, verschlüsselt, auf getrennten Speicher kopiert und in leere Instanz wiederhergestellt (automatisierter Test).
10. Migration mit absichtlichem Fehler bricht ab, ohne Teilzustand (Szenario 12).

### Phase 2 – Artikel, Tische, POS-Grundfunktionen, Bons, Druck

Inhalt: Artikelverwaltung inkl. Modifier/Menüs/Preislisten/Verfügbarkeit/Allergene,
Steuerklassen (konfiguriert, nicht codiert), Räume und Tischplan-Editor,
`local-bridge` (Basis: LAN-Hub, lokale DB, Echtzeit, Druck), POS (Tisch öffnen,
bestellen, ändern, Gänge, halten, senden, stornieren, verschieben, zusammenlegen),
Bon-Routing, ESC/POS-Druck mit Warteschlange/Fallback, Import aus Lightspeed (falls freigegeben).

**Abnahmekriterien:**
1. Ein vollständiger Tischablauf (öffnen → bestellen mit Modifier und Allergie → Gang 1 senden → Gang 2 abrufen → Storno einer Position) funktioniert auf zwei Tablets gleichzeitig; Statuswechsel erscheint auf dem zweiten Gerät < 1 s (LAN).
2. Bei getrenntem Internet (Bridge erreichbar) funktioniert derselbe Ablauf vollständig; nach Wiederverbindung sind alle Ereignisse genau einmal in der Cloud (Szenario 1).
3. Doppelter Tipp auf „Senden" erzeugt genau einen Bon (Test).
4. Zwei Geräte ändern denselben Tisch gleichzeitig: kein Datenverlust, Konflikt wird angezeigt (Szenario 7).
5. Drucker aus: Job bleibt in Warteschlange, Alarm am POS, Fallback-Drucker druckt mit Kennzeichnung (Szenario 5).
6. Bons tragen Tisch, Gäste, Mitarbeiter, Zeit, Gang, Modifier, Allergien hervorgehoben, Kennzeichnung NACHSENDUNG/STORNO/NACHDRUCK (Snapshot-Tests des gerenderten Bons).
7. Preisberechnung (Preisliste, Happy Hour, Take-away, Menü, Aufpreise) durch Tabellentests mit ≥ 50 Fällen abgedeckt.
8. Lokale POS-Aktion < 200 ms (gemessen auf Referenz-Tablet).
9. Abnahme an echter Hardware im Restaurant (Testmodus, keine echten Umsätze).

### Phase 3 – Rechnungen, Bargeld, Zahlungen, Gutscheine, Anzahlungen, Tagesabschluss, Finanzberichte

**Abnahmekriterien:**
1. Rechnungsnummern je Kreis lückenlos und eindeutig, auch bei 2 Geräten + Internetausfall; Lückenprüfung automatisiert (Test mit 10 000 Belegen).
2. Rechnungen, Zahlungen, Kassenbuchungen, Ledger-Einträge sind mit Anwendungsrolle nicht änderbar/löschbar (Test).
3. Storno/Gutschrift referenziert Originalbeleg; Korrektur nach Tagesabschluss landet im neuen Geschäftstag; Z-Bericht des Vortags bleibt bitgenau gleich (Szenario 9).
4. Teilen nach Sitzplatz, Artikel, gleichmäßig, Betrag: Summe der Teilrechnungen = Gesamtsumme auf den Cent; Rundungsrest-Regel dokumentiert und getestet.
5. Zahlungssimulator: verspätete Antwort, verlorene Antwort, doppelter Webhook, doppelter Tipp → in allen Fällen genau eine Belastung und korrekte Zuordnung (Szenarien 2, 3, 4, 6).
6. Tisch während Teilzahlung verschieben: Zahlungen bleiben der Bestellung zugeordnet (Szenario 8).
7. Gutschein: jede Wertänderung ist eine Ledger-Buchung; doppelte Einlösung mit gleichem Schlüssel wirkt einmal (Szenario 10); Restwert = Summe Ledger.
8. Kassensitzung: erwarteter Bestand = Anfang + Bar-Einnahmen + Einlagen − Ausgaben − Bar-Erstattungen; Differenz protokolliert.
9. Steuerzusammenfassung stimmt mit vom **Fiduciaire freigegebenen** Testfällen überein.
10. Berichte aus Grunddaten reproduzierbar: zweimalige Erzeugung → identische Prüfsumme.
11. Es existiert kein Codepfad, der Kartennummern annimmt (Code-Review + Test, dass API solche Felder ablehnt).
12. Fiduciaire nimmt Musterbelege und Export-Basis ab.

### Phase 4 – Reservierungen, Verfügbarkeit, Tischzuweisung, Gäste, Benachrichtigungen

**Abnahmekriterien:**
1. Widget in FR/DE/EN/LB, mobil, Lighthouse-Barrierefreiheit ≥ 95 und axe-core ohne kritische Fehler; Tastaturbedienung vollständig.
2. Verfügbarkeitsabfrage < 1 s (p95) bei realistischen Daten.
3. Keine Überbuchung über konfigurierte Grenzen bei 50 parallelen Buchungsversuchen auf denselben Slot (Lasttest).
4. Gleichzeitige Änderung online/intern → Versionskonflikt, keine stille Überschreibung (Szenario 11).
5. Automatische Tischzuweisung: Testkatalog (≥ 30 Fälle) mit erwarteter Zuordnung nach Regeln (Personen, Kombinationen, Folgereservierungen, Barrierefreiheit, minimaler Verschnitt); Vorschlag manuell überschreibbar.
6. Anzahlung über Sandbox des Zahlungsanbieters; Reservierung erst nach Webhook bestätigt; abgelaufener Halt gibt Slot frei.
7. Allergien nur mit `guest.sensitive.view` sichtbar; jeder Lesezugriff auditiert (Test).
8. Einwilligung mit Textversion, Zeitpunkt, Quelle gespeichert; Widerruf wirkt sofort auf Marketingversand.
9. Anonymisierung entfernt personenbezogene Daten, Rechnungen bleiben erhalten und referenzieren anonymisierten Gast.
10. Vorlagen: Vorschau und Testversand in allen Sprachen; Versionswechsel nachvollziehbar.
11. Zenchef-Probeimport in Staging mit Summenabgleich (Anzahl Gäste, Einwilligungen, zukünftige Reservierungen).

### Phase 5 – KDS, Gruppen, Events, Produktionsplanung

**Abnahmekriterien:**
1. KDS zeigt Bons < 1 s nach Senden (LAN), Statuswechsel synchron auf POS.
2. KDS-Neustart/Verbindungsabbruch: alle offenen Bons nach Wiederverbindung vollständig, ohne Duplikate.
3. Farbstufen und Timer gemäß Konfiguration (Tests mit simulierter Zeit).
4. Event-Angebot: Versionen unveränderlich, Annahme mit Nachweis, Produktionsliste und XLSX-Auswahlliste stimmen mit Gästeauswahl überein.
5. Produktionsaufgaben aus Reservierungsprognose/Eventmengen mit Rezeptskalierung korrekt (Tabellentests).

### Phase 6 – Lager, Rezepturen, Lieferanten, Inventur, Wareneinsatz

**Abnahmekriterien:**
1. Einheitenumrechnung und Rezeptkosten (inkl. Unterrezepte, Verluste) per Tabellentests mit exakter Dezimalarithmetik.
2. Verkauf bucht theoretischen Verbrauch; Inventur erzeugt Korrekturbewegung mit Grund, Benutzer, Audit.
3. Bestandskorrekturen ohne Grund werden abgelehnt.
4. Wareneinsatz/Deckungsbeitrag-Bericht reproduzierbar und mit Handrechnung an Stichprobe abgeglichen.

### Phase 7 – Offline-Härtung, Synchronisation, Konfliktlösung, Notfallbetrieb

**Abnahmekriterien:**
1. Chaos-Testsuite: zufällige Netzwerkunterbrechungen, Neustarts von Bridge/Geräten, Nachrichten doppelt/verspätet/umsortiert → Endzustand in Cloud identisch mit Referenz (≥ 1 000 simulierte Abläufe).
2. Ganzer Service-Abend offline simuliert (≥ 300 Bestellpositionen, 60 Rechnungen) → vollständige, idempotente Synchronisation.
3. Bridge-Ausfall: Notfallmodus am Einzelgerät gemäß freigegebener Regel (F-LEG-5), spätere Zusammenführung ohne Nummernkonflikt.
4. Notfallhandbuch im Restaurant mit Personal geprobt.

### Phase 8 – Sicherheit, Last, Backup-Restore, Buchhaltungsexport, Betriebsdoku

**Abnahmekriterien:**
1. Sicherheitsprüfung (OWASP ASVS Level 2 als Leitfaden, automatisierte DAST-Scans, manuelle Prüfung); keine offenen hohen/kritischen Befunde.
2. Lasttest: 3× erwartete Spitzenlast (Samstagabend + Online-Buchungen) ohne Fehler, Zielzeiten eingehalten.
3. Vollständige Wiederherstellung auf neuem Server nach Anleitung durch eine zweite Person; dokumentierte RTO/RPO erreicht (Szenario 13).
4. Fiduciaire-Export im abgestimmten Format vom Fiduciaire schriftlich abgenommen.
5. Betriebsdokumentation vollständig (siehe Dokumentationsliste).

### Phase 9 – Parallelbetrieb, Korrektur, Abnahme, Produktionsstart

**Abnahmekriterien:**
1. Mindestens 4 Wochen Parallelbetrieb (Dauer von Ihnen festzulegen) mit täglichem Abgleich der Umsätze/Zahlungen gegen Lightspeed; Differenzen erklärt.
2. Keine offenen Fehler der Kategorie kritisch/hoch.
3. Migrationen von Zenchef/Lightspeed final durchgeführt und abgeglichen.
4. Schulung aller Rollen abgeschlossen.
5. **Ausdrückliche schriftliche Freigabe** des Betreibers für den Produktionsstart.

## 2. Geschätzte Komplexität je Modul

Skala: S (klein) · M · L · XL · XXL. Personenwochen (PW) = grobe Spanne für eine
erfahrene Vollzeit-Entwicklungsperson inkl. Tests und Doku, **ohne** Wartezeiten
auf Entscheidungen, Hardware oder Anbieter. Die Schätzung ist mit hoher Unsicherheit
behaftet (±50 %) und wird nach Phase 1 präzisiert.

| Modul | Komplexität | PW (Spanne) | Haupttreiber |
|---|---|---|---|
| Monorepo, CI/CD, Umgebungen, Docker | M | 2–3 | Sorgfältige Trennung, Pipelines |
| Auth, Geräte, Sessions, 2FA, PIN | L | 3–5 | Sicherheit, Geräte-Vertrauen offline |
| Permissions, Rollen, Mandanten, RLS | L | 3–4 | RLS mit Prisma, Testabdeckung |
| Audit-Log (unveränderlich, Hash-Kette) | M | 1–2 | |
| Übersetzungsinfrastruktur | S | 1 | |
| Artikel, Modifier, Menüs, Preislisten, Steuerklassen | L | 4–6 | viele Regeln, Preisberechnung |
| Tischplan-Editor + Live-Tischplan | L | 3–5 | grafische UI, Echtzeit |
| POS-Bestellung (Gänge, Sitzplätze, Storno, Verschieben, Zusammenlegen) | XL | 6–9 | UX, Zustände, Nebenläufigkeit |
| local-bridge (Hub, lokale DB, Echtzeit) | XL | 5–8 | verteiltes System |
| Druck (ESC/POS, Routing, Warteschlange) | M | 2–4 | Hardware-Vielfalt |
| Rechnungen, Teilen, Nummernkreise, Storno/Gutschrift | XL | 5–8 | Recht, Rundung, Unveränderlichkeit |
| Zahlungen + Provider-Abstraktion + 1 Anbieter | L | 4–6 | Fehlerszenarien, Anbieter-API |
| Bargeld, Kassensitzung, Z-Bericht, Tagesabschluss | L | 3–4 | |
| Gutscheine (Ledger, Online-Shop, PDF) | L | 3–5 | |
| Anzahlungen, Garantie, No-show | L | 3–4 | Anbieterabhängig |
| Finanzberichte + Exporte | L | 3–5 | Reproduzierbarkeit |
| Reservierungs-Engine (Verfügbarkeit, Regeln) | XL | 5–7 | Regelvielfalt, Parallelität |
| Automatische Tischzuweisung | L | 3–4 | Optimierung |
| Reservierungswidget (4 Sprachen, WCAG) | L | 3–4 | |
| Reservierungsverwaltung (Kalender, Drag-and-drop) | L | 4–5 | |
| Gästekartei + DSGVO-Funktionen | L | 3–5 | |
| Benachrichtigungen (Vorlagen, Versionen, Provider) | M | 2–3 | |
| Kitchen Display | M | 2–4 | |
| Gruppen und Events | L | 4–6 | Angebotslogik |
| Produktionsplanung | M | 2–4 | |
| Lager, Rezepturen, Inventur, Wareneinsatz | XL | 6–9 | Einheiten, Kostenrechnung |
| Mitarbeiterzeiten, Auswertungen | M | 2–3 | |
| Offline-Härtung, Konflikte, Notfallmodus | XL | 5–8 | Chaos-Tests |
| Sicherheitsprüfung, Lasttests | M | 2–4 | |
| Backup/Restore, Monitoring, Betriebsdoku | M | 3–4 | |
| Fiduciaire-Export | M | 1–3 | Formatabstimmung |
| Migration Lightspeed/Zenchef | M | 2–4 | Datenqualität |
| **Summe (grob)** | | **≈ 110–170 PW** | entspricht ca. 2,5–4 Personenjahren |

Realistisch bedeutet das: Mit einer Person 2,5–4 Jahre, mit einem Team von 3–4
erfahrenen Personen etwa 9–15 Monate bis Phase 9 – Parallelbetrieb eingeschlossen.
Eine frühere Teil-Ablösung ist möglich (z. B. Reservierung/Zenchef zuerst, da
weniger kritisch als die Kasse – siehe Entscheidung D-2).
