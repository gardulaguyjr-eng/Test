# BOHO OS – Offene Fragen

Stand: 2026-12-19 · Ersetzt `docs/phase-0/01-offene-fragen.md` (alte IDs in Klammern).

**Benötigt bis** nennt die Phase, vor deren Beginn die Antwort vorliegen muss.
⛔ = blockiert den Beginn von Phase 1. Antworten bitte mit ID, z. B. „Q-TEC-04: neues Repo“.
Beantwortete Fragen werden mit Datum, Antwort und ggf. DEC-Verweis ergänzt, nie gelöscht.

## Blocker für Phase 1 (Übersicht)

| ID | Kurzfrage |
|---|---|
| Q-TEC-03 ⛔ | Wer entwickelt mit, wer prüft Code, wer betreibt das System später? |
| Q-TEC-04 ⛔ | Dieses Repository oder ein neues privates Repository `boho-os`? |
| Q-TEC-02 | Hosting – wird erst zum Ende von Phase 1 (Staging) gebraucht. |

## A. Recht und Steuern (mit Fiduciaire / Datenschutzberater)

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-LEG-01 (F-LEG-1) | Besteht zum geplanten Start in Luxemburg eine Pflicht zu einer zertifizierten/fiskalisierten Kasse, oder ist sie angekündigt? | Schriftliche Auskunft Fiduciaire; `FiscalAdapter` ist vorgesehen (ARC-015). | Phase 3 | offen |
| Q-LEG-02 (F-LEG-2) | Pflichtangaben auf Kassenbeleg und Rechnung; ab welchem Betrag/für wen eine vollständige Rechnung? | Fiduciaire liefert Musterbeleg. | Phase 3 | offen; vorläufige Pflichtangaben konfigurierbar (DEC-067) |
| Q-LEG-03 (F-LEG-3) | Steuersatz-Zuordnung: Speisen vor Ort, Take-away, alkoholfreie und alkoholische Getränke, Gutscheine (Einzweck/Mehrzweck), Anzahlungen, Raummiete, Eventpauschalen. | Fiduciaire liefert Tabelle; nur Konfiguration. | Phase 2 (Klassen), 3 (Sätze) | offen |
| Q-LEG-04 (F-LEG-4) | Steuerrundung je Beleg und Satz oder je Position? | je Beleg und Satz | Phase 3 | beantwortet: je Beleg und Satz (Fiduciaire, DEC-063) |
| Q-LEG-05 (F-LEG-5) | Struktur der Nummernkreise (je Standort und Belegart?). Ist der Notfallablauf bei Bridge-Ausfall (Papierquittung, Beleg mit Nummer erst nach Wiederherstellung, OFF-015) zulässig? | Kreis je Standort/Belegart; Notfall nur nach Freigabe | Phase 3 / 7 | offen |
| Q-LEG-06 (F-LEG-6) | Aufbewahrungsfristen für Belege, Kassenberichte, Audit-Log, Gästedaten, Reservierungen, Backups. | Buchhaltung 10 Jahre (zu bestätigen); Gäste 24 Monate Inaktivität | Phase 1 (Backup-Aufbewahrung), 4 | offen |
| Q-LEG-07 (F-LEG-7) | Ist eine strukturierte E-Rechnung für Firmenkunden nötig oder absehbar? | zunächst PDF | Phase 8 | offen |
| Q-LEG-08 (F-LEG-8) | Steuerliche und arbeitsrechtliche Behandlung von Trinkgeld (bar und Karte). | separat, nicht Umsatz | Phase 3 | offen |
| Q-LEG-09 (F-LEG-9) | Gutscheine: Gültigkeitsdauer, Rückerstattbarkeit, Übertragbarkeit, Umgang mit Restwert nach Ablauf. | Vorgabe Betreiber | Phase 3 | offen |
| Q-LEG-10 (F-LEG-10) | Gibt es einen Datenschutzberater, eine Datenschutzerklärung, ein Verarbeitungsverzeichnis? Rechtsgrundlage für Bewertungsanfragen und Gesundheitsdaten im Widget? | Bestehendes prüfen lassen | Phase 4 | offen |
| Q-LEG-11 (F-LEG-11) | Firmenname, Rechtsform, Adresse, MwSt.-Nummer, RCS-Nummer für Belege. | – | Phase 3 | offen |
| Q-LEG-12 (neu) | Beim Teilen nach frei gewähltem Betrag: Ist die anteilige Steueraufteilung je Satz zulässig? Ein Beleg pro Teilrechnung oder pro Zahlung? | anteilig; ein Beleg pro Teilrechnung | Phase 3 | offen |
| Q-LEG-13 (neu) | Menüs mit Bestandteilen unterschiedlicher Steuersätze (z. B. Menü inkl. Wein): Aufteilungsverfahren? | anteilig nach Einzelpreisen | Phase 2 | beantwortet: anteilig nach Einzelpreisen (Fiduciaire, DEC-063) |

## B. Zahlungen

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-PAY-01 (F-PAY-1) | Welcher Zahlungsanbieter/Acquirer und welche Terminals sind im Einsatz (Modell, Vertrag, Laufzeit, heute in Lightspeed integriert?) | – | Phase 3 | offen |
| Q-PAY-02 (F-PAY-2) | Bereitschaft zum Anbieterwechsel, falls keine geeignete API vorhanden ist? | Kriterien in PAYMENT_STRATEGY §8 | Phase 3 | offen |
| Q-PAY-03 (F-PAY-3) | Weitere Zahlungsmittel: Payconiq, Essensgutscheine, Überweisung, Rechnung auf Firmenkonto? | – | Phase 3 | offen |
| Q-PAY-04 (F-PAY-4) | Kreditkartengarantie/No-show-Gebühr gewünscht? Form (Tokenisierung oder Vorautorisierung)? | Tokenisierung beim Anbieter | Phase 4 | offen |
| Q-PAY-05 (F-PAY-5) | Integrierte Terminalanbindung oder zunächst nur manuelle Erfassung? | integriert, manueller Notfall | Phase 3 | offen |

## C. Hardware und Netzwerk

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-HW-01 (F-HW-1) | Vorhandene Geräte: Anzahl/Modell/Betriebssystemversion der iPads/Android-Tablets, Handgeräte. | – | Phase 2 | offen |
| Q-HW-02 (F-HW-2) | Drucker: Hersteller, Modell, Anschluss, Standort (Bar, Küche, kalt, Dessert, Pass, Kasse). | ESC/POS-Netzwerkdrucker | Phase 2 | offen |
| Q-HW-03 (F-HW-3) | Kassenschublade vorhanden, Anschluss über Drucker? | – | Phase 3 | offen |
| Q-HW-04 (F-HW-4) | Mini-PC als Bridge + Ersatzgerät + USV akzeptiert? | ja (DEC-003, DEC-024) | Phase 2 | offen |
| Q-HW-05 (F-HW-5) | Netzwerk: Router, WLAN-Abdeckung Terrasse/Garten, getrenntes Gäste-WLAN, Mobilfunk-Backup? | Betriebs-VLAN + LTE-Backup | Phase 2 | offen |
| Q-HW-06 (F-HW-6) | Anzahl und Standorte der KDS-Bildschirme; Touch oder Bump-Bar? | – | Phase 5 | offen |
| Q-HW-07 (F-HW-7) | Barcode-Scanner im Einsatz? | optional | Phase 2 | offen |

## D. Betrieb und Abläufe

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-OPS-01 (F-OPS-1) | Öffnungszeiten, Services, Ruhetage, saisonale Terrassenzeiten. | – | Phase 4 | offen |
| Q-OPS-02 (F-OPS-2) | Liste der Tische, Kombinationen, Bereiche (angekündigt). | Vorlage wird geliefert | Phase 2 | offen |
| Q-OPS-03 (F-OPS-3) | Mitarbeiter gesamt und gleichzeitig; Spitzenwerte eines Samstagabends (Gäste, Bons, Zahlungen pro Stunde). | – | Phase 2 (Rollen), 8 (Last) | offen |
| Q-OPS-04 (F-OPS-4) | Geht der Geschäftstag über Mitternacht? Tagesgrenze? | 05:00 | Phase 1 | offen |
| Q-OPS-05 (F-OPS-5) | Gemeinsame Kassenlade oder Kellner-Portemonnaie? | aktuelle Praxis | Phase 3 | offen |
| Q-OPS-06 (neu) | Bestätigung bzw. Anpassung der Rollen-/Permission-Matrix (SECURITY §2.1), inkl. Rabattgrenzen und Stornofrist für SERVICE. | Vorschlag übernehmen | Phase 1 | offen |
| Q-OPS-07 (F-OPS-6) | Arbeiten Sie mit Gängen und Gangabruf? | ja | Phase 2 | vorläufig ja (DEC-054) |
| Q-OPS-08 (F-OPS-7) | Happy Hour, unterschiedliche Preise je Bereich, Mittagsmenüs? | – | Phase 2 | offen |
| Q-OPS-09 (F-OPS-8) | Terrasse manuell schalten – bestätigt? | manuell | Phase 4 | offen |
| Q-OPS-10 (F-OPS-9) | Online buchbare Experiences? | – | Phase 4 | offen |

## E. Migration

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-MIG-01 (F-MIG-1) | Welche Daten aus Lightspeed übernehmen? Export oder API-Zugang verfügbar? | Artikelstamm, ggf. Tischplan | Phase 2 | offen |
| Q-MIG-02 (F-MIG-2) | Welche Daten aus Zenchef? Vollständiger Export (inkl. Einwilligungsnachweise) verfügbar? | Gäste, Einwilligungen, zukünftige Reservierungen, offene Gutscheine | Phase 4 | offen |
| Q-MIG-03 (F-MIG-3) | Vertragslaufzeiten und Kündigungsfristen Lightspeed/Zenchef. | Zeitplan daran ausrichten | Phase 1 (Planung) | offen |
| Q-MIG-04 (F-MIG-4) | Reservierungskanäle über Zenchef (Google, TheFork, Instagram), die erhalten bleiben müssen? | vor Zenchef-Kündigung klären | Phase 4 | offen |
| Q-MIG-05 (F-MIG-5) | Bestehende Gutscheine mit Codes, die einlösbar bleiben müssen? Wo sind sie erfasst? | Import mit Original-Code | Phase 3 | offen |
| Q-MIG-06 (F-MIG-6) | Webseite (CMS) und Domain für das Widget. | eigene Subdomain + Einbettung | Phase 4 | offen |

## F. Technik und Organisation

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-TEC-01 (F-TEC-1) | POS als React-Native-App oder PWA? | React Native (DEC-002) | Phase 2 | **beantwortet 2026-12-20: PWA (DEC-052)** |
| Q-TEC-02 (F-TEC-2) | Hosting-Anbieter, Datenstandort, Budget. | EU-Anbieter, verwaltete DB, Backup bei zweitem Anbieter | Ende Phase 1 | offen |
| Q-TEC-03 ⛔ (F-TEC-3) | Team: Wer entwickelt mit, wer macht Code-Reviews, wer betreibt das System (Updates, Bereitschaft)? | mindestens eine verantwortliche Person für Review und Betrieb | Phase 1 | offen |
| Q-TEC-04 ⛔ (F-TEC-4) | Repository: dieses (`Test`) oder neues privates `boho-os`? | neues privates Repository | Phase 1 | offen |
| Q-TEC-05 (F-TEC-5) | Verfügbare Domains/Subdomains. | `book.`, `admin.`, `api.` | Ende Phase 1 | offen |
| Q-TEC-06 (F-TEC-6) | Alarmierungskanäle und Empfänger. | E-Mail + SMS an Owner und diensthabenden Manager | Phase 1 | offen |
| Q-TEC-07 (F-TEC-7) | Darf der Lightspeed-K-Series-Connector lesend zur Analyse des Artikelstamms genutzt werden? (In den bisherigen Sitzungen war er nicht erreichbar.) | nur nach ausdrücklicher Freigabe | Phase 2 | **beantwortet 2026-12-20: nein, nur CSV/XLSX (DEC-053)** |

## G. Fachliche Details

| ID | Frage | Benötigt bis | Status |
|---|---|---|---|
| Q-FUN-01 | Rabattarten und Grenzen je Rolle; „offert“-Regeln. | Phase 2 | vorläufig nach SECURITY §2.1 (DEC-054) |
| Q-FUN-02 | Personalessen über die Kasse buchen (0 € oder Personalpreis)? | Phase 3 | offen |
| Q-FUN-03 | Anzahlungsregeln: Personenzahl, Tage, Beträge, Stornofristen, No-show-Gebühr. | Phase 4 | offen |
| Q-FUN-04 | Reservierungsparameter: Slot-Raster, Aufenthaltsdauer je Gruppengröße, max. Gruppengröße online, Vorlauf, Horizont, Taktung, Überbuchung. | Phase 4 | offen |
| Q-FUN-05 | Welche Gästenachrichten per SMS (Kosten), welche per E-Mail? | Phase 4 | offen |
| Q-FUN-06 | Vorlagen für Gruppenangebote, Menüvorschläge, Getränkepauschalen? | Phase 5 | offen |
| Q-FUN-07 | Lieferanten, heutiger Bestellablauf, vorhandene Inventurlisten? | Phase 6 | offen |
| Q-FUN-08 | Muss die Zeiterfassung gesetzlichen Anforderungen genügen, oder reicht eine einfache Erfassung? | Phase 5 | offen |
| Q-FUN-09 | Zusätzliche Kennzeichnungen neben den 14 EU-Allergenen (vegan, vegetarisch, scharf …)? | Phase 2 | vorläufig vegan, vegetarisch, scharf (DEC-054) |

## H. Lager

| ID | Frage | Vorschlag | Benötigt bis | Status |
|---|---|---|---|---|
| Q-STK-01 | Inventurhäufigkeit und -umfang (wöchentlich Teilinventur, monatlich voll?). | monatlich voll | Phase 6 | offen |
| Q-STK-02 | Bewertungsmethode für Lagerwert/Wareneinsatz. | gleitender Durchschnittspreis | Phase 6 | offen |
