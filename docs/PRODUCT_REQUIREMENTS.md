# BOHO OS – Produktanforderungen (PRD)

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe**

## 0. Konventionen

### 0.1 Prioritäten

| Kennzeichen | Bedeutung |
|---|---|
| **MUST** | Pflicht für die Ablösung von Lightspeed/Zenchef bzw. aus den unverhandelbaren Regeln. Ohne Erfüllung keine Abnahme der Phase. |
| **SHOULD** | Gehört in die genannte Phase; darf mit Ihrer Zustimmung in eine spätere Phase rutschen. |
| **COULD** | Wünschenswert, wird nur umgesetzt, wenn Zeit bleibt oder Sie es priorisieren. |
| **OUT_OF_SCOPE** | Wird bewusst nicht gebaut (oder erst nach erneuter Entscheidung). |

### 0.2 Anforderungs-IDs

Jede ID ist **genau in einem Dokument definiert**; andere Dokumente verweisen nur darauf.
IDs werden nie neu vergeben. Entfällt eine Anforderung, bleibt die ID mit Status
`ENTFALLEN` und Verweis auf die Entscheidung im DECISION_LOG stehen.

| Präfix | Bereich | Definiert in |
|---|---|---|
| GEN | Allgemein, systemweit | dieses Dokument |
| TEN | Mandanten, Standorte | dieses Dokument |
| I18N | Sprachen, Übersetzungen | dieses Dokument |
| CAT | Artikel, Menüs, Preise | dieses Dokument |
| TBL | Räume, Tischplan | dieses Dokument |
| POS | Kasse, Bestellungen | dieses Dokument |
| KDS | Kitchen Display | dieses Dokument |
| GST | Gästekartei | dieses Dokument |
| NOT | Benachrichtigungen | dieses Dokument |
| EVT | Gruppen, Veranstaltungen | dieses Dokument |
| PLN | Produktionsplanung | dieses Dokument |
| STK | Lager, Rezepturen, Lieferanten | dieses Dokument |
| STF | Mitarbeiter | dieses Dokument |
| RPT | Berichte | dieses Dokument |
| MIG | Datenübernahme | dieses Dokument |
| NFR | Nicht-funktionale Anforderungen (Leistung, Bedienung, Barrierefreiheit) | dieses Dokument |
| ARC | Architektur-Vorgaben | ARCHITECTURE.md |
| DB | Datenmodell-Regeln | DATABASE_MODEL.md |
| AUTH, PERM, SEC, AUD, PRV | Authentifizierung, Rechte, Sicherheit, Audit, Datenschutz | SECURITY.md |
| OFF | Offline, Synchronisation | OFFLINE_STRATEGY.md |
| PAY, VOU, DEP | Zahlungen, Gutscheine, Anzahlungen | PAYMENT_STRATEGY.md |
| PRT | Druck | PRINTING_STRATEGY.md |
| RES | Reservierung | RESERVATION_RULES.md |
| INV, TAX, CASH, ACC | Rechnungen, Steuern, Bargeld, Buchhaltungsexport | ACCOUNTING_REQUIREMENTS.md |
| TST | Testanforderungen | TEST_STRATEGY.md |
| OPS, MON | Deployment, Monitoring | DEPLOYMENT.md |
| BAK, DR | Backup, Wiederherstellung | DISASTER_RECOVERY.md |

### 0.3 Rückverfolgbarkeit

- Jeder automatisierte Test nennt die abgedeckten IDs im Testnamen, z. B.
  `it('[POS-005] Storno nach Senden verlangt Grund und Berechtigung', …)`.
- Jeder Commit/Pull Request nennt die IDs in einer Zeile `Refs: POS-005, AUD-004`.
- Ein CI-Skript erzeugt `docs/testing/traceability.md` (ID → Tests → Status) und
  schlägt fehl, wenn eine MUST-Anforderung einer abgeschlossenen Phase keinen Test hat
  (Details: TEST_STRATEGY.md, TST-002).

### 0.4 Spalte „Phase“

Die Phase entspricht ROADMAP.md (nach Prüfbericht angepasst).

---

## 1. Allgemein (GEN)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| GEN-001 | MUST | BOHO OS besteht aus Backoffice (`admin-web`), Kasse (POS), Kitchen Display (KDS), öffentlicher Reservierungs-/Gutscheinseite (`reservation-web`), lokalem Restaurantdienst (`local-bridge`) und einem gemeinsamen Cloud-Backend. | 1 |
| GEN-002 | MUST | Alle Zeitpunkte werden in UTC gespeichert und in der Zeitzone des Standorts (BOHO: Europe/Luxembourg) angezeigt, auch über Sommer-/Winterzeit-Wechsel korrekt. | 1 |
| GEN-003 | MUST | Jeder Standort hat einen **Geschäftstag** mit konfigurierbarer Tagesgrenze (Vorschlag 05:00). Umsätze nach Mitternacht zählen zum vorherigen Geschäftstag. | 1 |
| GEN-004 | MUST | Fachliche Konfiguration (Steuern, Nummernkreise, Texte, Regeln, Vorlagen) erfolgt im Backoffice ohne Code-Änderung und wird mit Gültigkeitsdatum versioniert. | 1 |
| GEN-005 | SHOULD | **Schulungsmodus** je Gerät: gleiche Bedienung, getrennte Daten, keine echten Belegnummern, keine Zahlungen beim Anbieter, deutlich gekennzeichnet. | 3 |
| GEN-006 | MUST | Stammdaten (Artikel, Tische, Benutzer, Gäste, Zutaten) werden archiviert, nicht gelöscht, sobald sie in Bewegungsdaten verwendet wurden. | 1 |
| GEN-007 | MUST | Für Stammdaten ist ein Änderungsverlauf (wer, wann, vorher, nachher) einsehbar. | 2 |
| GEN-008 | SHOULD | Import und Export von Stammdaten über CSV und XLSX mit Vorschau, Validierung und Fehlerprotokoll vor dem Übernehmen. | 2 |

## 2. Mandanten und Standorte (TEN)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| TEN-001 | MUST | Jeder betriebliche Datensatz trägt eine `tenantId`. Ausnahmen (z. B. globaler Permission-Katalog) sind in DATABASE_MODEL.md aufgelistet. | 1 |
| TEN-002 | MUST | Daten eines Mandanten sind für keinen anderen Mandanten abrufbar (technische Umsetzung: SEC-024). | 1 |
| TEN-003 | MUST | Ein Mandant hat einen oder mehrere Standorte; Tische, Kassen, Drucker, Geräte und Nummernkreise sind standortbezogen. | 1 |
| TEN-004 | MUST | Getrennt je Mandant: Konfiguration, Steuersätze, Nummernkreise, Rollen und Benutzerzuordnungen. | 1 |
| TEN-005 | SHOULD | Plattform-Verwaltung (SUPER_ADMIN) kann Mandanten und Standorte anlegen; jede Aktion wird auditiert. | 1 |
| TEN-006 | OUT_OF_SCOPE | Selbstregistrierung neuer Restaurants, Abrechnung von Mandanten, mandantenspezifisches Branding-Portal. | – |

## 3. Sprachen (I18N)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| I18N-001 | MUST | Alle Oberflächen sind auf Französisch, Deutsch und Englisch verfügbar; Sprache je Benutzer wählbar. | 1 |
| I18N-002 | MUST | `reservation-web`, Gutscheinshop und Gästebenachrichtigungen unterstützen zusätzlich Luxemburgisch. Die luxemburgischen Texte liefert der Betreiber. | 4 |
| I18N-003 | MUST | Kein sichtbarer Text im Programmcode; alle Texte in Übersetzungsdateien. Eine automatische Prüfung in CI schlägt bei fest codierten Texten fehl. | 1 |
| I18N-004 | MUST | Übersetzbare Stammdaten: Artikel- und Kategorienamen, Beschreibungen, Allergene, Modifier, Experiences, Bereiche, Benachrichtigungsvorlagen, Rechtstexte. | 2 |
| I18N-005 | MUST | Konfigurierbare Ersatzsprache; fehlende Übersetzungen werden im Backoffice markiert. | 1 |
| I18N-006 | MUST | Zahlen, Datumsangaben und Beträge werden je Sprache korrekt formatiert (z. B. `12,50 €`). | 1 |
| I18N-007 | SHOULD | Sprache von Kundenbelegen (Rechnung, Gutschein-PDF) wählbar. | 3 |

## 4. Artikel, Menüs, Preise (CAT)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| CAT-001 | MUST | Kategorien und Unterkategorien mit Reihenfolge und Farbe. | 2 |
| CAT-002 | MUST | Artikel mit Name (übersetzt), Küchenbonname, interner SKU, optionalem Barcode, Beschreibung und Zusatzinformationen. | 2 |
| CAT-003 | MUST | Varianten eines Artikels (z. B. Größe) mit eigenem Preis und eigener SKU. | 2 |
| CAT-004 | MUST | Modifiergruppen mit Pflichtauswahl, Mehrfachauswahl, Mindest- und Höchstauswahl und Aufpreis je Option. | 2 |
| CAT-005 | MUST | Garstufen und Beilagenwechsel als Modifier abbildbar; eine Option kann auf einen Artikel verweisen (für Lager und Routing). | 2 |
| CAT-006 | MUST | Menüs/Combos mit Gängen bzw. Wahl-Slots; Preis automatisch (Festpreis oder Summe ± Regeln). | 2 |
| CAT-007 | MUST | Die 14 EU-Hauptallergene je Artikel und Modifier-Option; zusätzliche eigene Kennzeichnungen (z. B. vegan, vegetarisch, scharf). | 2 |
| CAT-008 | MUST | Jeder Artikel hat eine Steuerklasse; der konkrete Steuersatz ergibt sich aus Steuerklasse, Verkaufsart und Datum (TAX-002). | 2 |
| CAT-009 | MUST | Preislisten je Verkaufsbereich (z. B. Innen, Terrasse, Bar) und Verkaufsart (Restaurant, Take-away). | 2 |
| CAT-010 | MUST | Zeitgesteuerte Preise (z. B. Happy Hour). Maßgeblich ist der Zeitpunkt der Positionserfassung. | 2 |
| CAT-011 | MUST | Zeitabhängige Verfügbarkeit (aktive Wochentage, Uhrzeiten, Zeiträume) je Artikel. | 2 |
| CAT-012 | MUST | Artikel „ausverkauft“ schalten; Änderung erscheint innerhalb 1 s auf allen Geräten des Standorts, auch offline (über die Bridge). | 2 |
| CAT-013 | MUST | Produktionsstation je Artikel (Routing siehe PRT-006). | 2 |
| CAT-014 | MUST | Offene Artikel und manuelle Preise nur mit Berechtigung `order.price.override`. | 2 |
| CAT-015 | MUST | Preisänderungen werden auditiert (AUD-004) und gelten nur für neue Positionen; erfasste Positionen behalten ihren Preis. | 2 |
| CAT-016 | MUST | POS-Tastenlayout: Reihenfolge, Farben, Schnellzugriff-Seiten je Gerät oder Bereich konfigurierbar. | 2 |
| CAT-017 | MUST | Sonderartikel für Gutscheinverkauf und Anzahlung mit eigener steuerlicher Behandlung (TAX-008). | 3 |
| CAT-018 | SHOULD | Einkaufspreis je Artikel (ab Phase 6 aus Rezeptur berechnet). | 2 |
| CAT-019 | SHOULD | Import/Export des Artikelstamms (siehe GEN-008, MIG-001). | 2 |
| CAT-020 | MUST | Rezeptur-Verknüpfung je Artikel und Modifier-Option (siehe STK-009). | 6 |

## 5. Räume und Tischplan (TBL)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| TBL-001 | MUST | Bereiche/Räume je Standort mit Typ (Innen, Veranda, Terrasse, Garten), Kapazität und Kennzeichen „wetterabhängig“. | 2 |
| TBL-002 | MUST | Grafischer Tischplan-Editor: Position, Form, Größe, Drehung, Mindest-/Höchstplätze. | 2 |
| TBL-003 | MUST | Tischattribute: barrierefrei, kinderwagengeeignet, Priorität, online buchbar, aktiv. | 2 |
| TBL-004 | MUST | Feste Tischkombinationen mit eigener Platzspanne und Kennzeichen „online buchbar“. | 2 |
| TBL-005 | MUST | Live-Status je Tisch: frei, belegt, reserviert, zu reinigen; Aktualisierung auf allen Geräten < 1 s im LAN. | 2 |
| TBL-006 | MUST | Tische spontan zusammenlegen und wieder trennen. | 2 |
| TBL-007 | MUST | Ganze Bestellung oder einzelne Positionen auf einen anderen Tisch verschieben, auch während bereits Teilzahlungen erfolgt sind. | 2 |
| TBL-008 | MUST | Wetterabhängige Bereiche manuell öffnen/schließen; beim Schließen erscheint die Liste betroffener Reservierungen. | 4 |
| TBL-009 | MUST | Tischplan zeigt die nächste Reservierung je Tisch und warnt, wenn eine laufende Belegung mit ihr kollidiert. | 4 |
| TBL-010 | SHOULD | Anzeige der Zeit seit letzter Bestellung/letztem Gang je Tisch. | 2 |
| TBL-011 | OUT_OF_SCOPE | Automatische Öffnung/Schließung von Außenbereichen nach Wetterprognose. | – |

## 6. Kasse und Bestellungen (POS)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| POS-001 | MUST | Bestellarten: Tisch, Theke (ohne Tisch), Take-away. | 2 |
| POS-002 | OUT_OF_SCOPE | Lieferung und Lieferplattformen (spätere Erweiterung). | – |
| POS-003 | MUST | Tisch öffnen mit Gästezahl; Gästezahl jederzeit änderbar. | 2 |
| POS-004 | MUST | Positionen hinzufügen, Menge ändern, entfernen, solange sie nicht gesendet sind (ohne Storno). | 2 |
| POS-005 | MUST | Storno gesendeter Positionen nur mit Grund und Berechtigung `order.cancel`; erzeugt Storno-Bon (PRT-010). | 2 |
| POS-006 | MUST | Freitext und Küchenhinweis je Position. | 2 |
| POS-007 | MUST | Offene Artikel (freier Name, freier Preis, Steuerklasse wählbar) nach CAT-014. | 2 |
| POS-008 | MUST | Optionale Sitzplatzzuordnung je Position. | 2 |
| POS-009 | MUST | Gangzuordnung, Positionen halten, Gang abrufen. | 2 |
| POS-010 | MUST | Bon erneut senden (Kennzeichnung NACHDRUCK). | 2 |
| POS-011 | MUST | Retoure (Rücknahme serviert/reklamiert) mit Grund; unterscheidbar vom Storno in Berichten. | 2 |
| POS-012 | MUST | Modifier-Auswahl mit Prüfung von Pflicht-, Mindest- und Höchstauswahl. | 2 |
| POS-013 | MUST | Menüs/Combos bestellen, Slots wählen, Bestandteile gangweise senden. | 2 |
| POS-014 | MUST | Allergene bei der Artikelauswahl sichtbar; operativer Allergiehinweis an Tisch, Sitzplatz oder Position, auf Bon/KDS hervorgehoben (PRV-011). | 2 |
| POS-015 | MUST | Rabatte auf Position oder Bestellung, in Prozent oder Betrag, inkl. „offert“ (100 %), immer mit Grund; Grenzen je Rolle über Permission-Constraint (`order.discount`). | 2 |
| POS-016 | MUST | Manager-Freigabe am Gerät: eine berechtigte Person bestätigt eine einzelne Aktion mit ihrer PIN, ohne den angemeldeten Mitarbeiter abzumelden (PERM-005). | 2 |
| POS-017 | MUST | Mitarbeiterwechsel am Gerät per PIN (AUTH-013). | 2 |
| POS-018 | MUST | Mehrfaches Tippen auf dieselbe Aktion (Senden, Bezahlen, Storno) wirkt genau einmal (OFF-003). | 2 |
| POS-019 | MUST | Gleichzeitige Bearbeitung desselben Tisches auf zwei Geräten: kein stiller Datenverlust; der Konflikt wird angezeigt (OFF-008). | 2 |
| POS-020 | MUST | Tisch/Bestellung an anderen Mitarbeiter übergeben (mit Audit). | 2 |
| POS-021 | MUST | Bestellung mit Reservierung und Gast verknüpfen (automatisch beim Setzen, manuell nachträglich). | 4 |
| POS-022 | SHOULD | Take-away mit Name und Abholzeit. | 2 |
| POS-023 | MUST | Sichtbarer Status je Gerät: Cloud verbunden, Bridge verbunden, Druckerfehler, Synchronisationsrückstand (OFF-010). | 2 |
| POS-024 | MUST | Tisch schließen nach vollständiger Bezahlung; Tisch wechselt auf „zu reinigen“ (konfigurierbar direkt auf „frei“). | 3 |
| POS-025 | SHOULD | Personalessen als eigene Buchungsart (Preis 0 oder Personalpreis, Lagerverbrauch), siehe Q-FUN-02. | 3 |
| POS-026 | COULD | Smartphone-Modus für Handbestellung am Tisch (gleiche App, kleines Layout). | 7 |
| POS-027 | OUT_OF_SCOPE | Gäste-Selbstbestellung per QR-Code, Kundendisplay. | – |

Rechnungen, Teilen, Zahlung und Bargeld: siehe ACCOUNTING_REQUIREMENTS.md und PAYMENT_STRATEGY.md.

## 7. Kitchen Display (KDS)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| KDS-001 | MUST | Stationen konfigurierbar (Küche, kalte Küche, Bar, Dessert, Pass); je Station Drucker, KDS oder beides (KDS-014). | 5 |
| KDS-002 | MUST | Offene Bons je Station mit Timer seit Eingang. | 5 |
| KDS-003 | MUST | Farbstufen nach Wartezeit, Schwellen je Station konfigurierbar. | 5 |
| KDS-004 | MUST | Gänge sichtbar; abgerufene Gänge hervorgehoben, gehaltene Gänge erkennbar. | 5 |
| KDS-005 | MUST | Status je Artikel und je Bon: neu, in Arbeit, bereit, serviert. | 5 |
| KDS-006 | MUST | Storno und Nachsendung deutlich gekennzeichnet. | 5 |
| KDS-007 | MUST | Allergiewarnung deutlich hervorgehoben. | 5 |
| KDS-008 | MUST | Akustisches Signal bei neuem Bon und Storno, je Station ein-/ausschaltbar. | 5 |
| KDS-009 | MUST | Nach Verbindungsabbruch oder Neustart sind alle offenen Bons vollständig und ohne Duplikate wieder da. | 5 |
| KDS-010 | MUST | Status „bereit“ erscheint auf den Servicegeräten. | 5 |
| KDS-011 | SHOULD | Pass-Ansicht: alle Stationen eines Tisches gesammelt. | 5 |
| KDS-012 | SHOULD | Letzte Aktion rückgängig machen. | 5 |
| KDS-013 | COULD | Bericht Zubereitungszeiten je Station/Artikel. | 5 |
| KDS-014 | MUST | Je Station wählbar: nur Drucker, nur KDS, beides. | 5 |

## 8. Gästekartei (GST)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| GST-001 | MUST | Felder: Vorname, Nachname, Telefon (international normalisiert), E-Mail, Sprache, optional Geburtstag, Adresse, Unternehmen. | 4 |
| GST-002 | MUST | Interne Notizen und vom Gast eingegebene Notizen getrennt; interne Notizen nie für Gäste sichtbar. | 4 |
| GST-003 | MUST | Allergien und Gesundheitsangaben als besonders geschützte Daten (PRV-010). | 4 |
| GST-004 | MUST | Tags (frei definierbar, z. B. VIP, Stammgast). | 4 |
| GST-005 | MUST | Abgeleitete Kennzahlen: Besuche, No-shows, Stornierungen, Rechnungsumsatz, Durchschnittsbon, Lieblingsartikel, bevorzugte Tische, Reservierungsquellen. | 4 |
| GST-006 | MUST | Duplikaterkennung (Telefon, E-Mail, Name) und Zusammenführen mit vollständiger Übernahme der Historie; Zusammenführung auditiert. | 4 |
| GST-007 | MUST | Suche nach Name, Telefon, E-Mail in < 500 ms (NFR-004). | 4 |
| GST-008 | MUST | Firmenkunden mit Rechnungsadresse und MwSt.-Nummer (für INV-007). | 3 |
| GST-009 | SHOULD | Gast sperren (z. B. wiederholte No-shows): Online-Buchung nur noch mit Anzahlung oder gar nicht, konfigurierbar. | 4 |
| GST-010 | MUST | Einwilligungen, Auskunft, Export, Anonymisierung, Löschanfrage, Einschränkung: siehe PRV-003 bis PRV-009. | 4 |

## 9. Benachrichtigungen (NOT)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| NOT-001 | MUST | Provider-Abstraktion für E-Mail und SMS; Anbieter je Mandant konfigurierbar. | 4 |
| NOT-002 | OUT_OF_SCOPE | WhatsApp (spätere Erweiterung; die Abstraktion lässt sie zu). | – |
| NOT-003 | MUST | Gästeereignisse: Reservierungsbestätigung, Erinnerung, Änderung, Stornierung, Wartelistenangebot, Anzahlungsaufforderung, Eingangsbestätigung Gruppenanfrage, Gutschein-Zustellung. | 4 |
| NOT-004 | SHOULD | Bewertungsanfrage nach dem Besuch (nur mit passender Rechtsgrundlage, Q-LEG-10). | 4 |
| NOT-005 | MUST | Vorlagen mehrsprachig, versioniert, mit Vorschau (Beispieldaten) und Testversand an eine eingegebene Adresse. | 4 |
| NOT-006 | MUST | Keine Vorlagentexte im Code; Platzhalter werden gegen eine erlaubte Liste geprüft. | 4 |
| NOT-007 | MUST | Zustellstatus, automatische Wiederholung, Behandlung unzustellbarer Adressen. | 4 |
| NOT-008 | MUST | Marketing-Nachrichten nur mit gültiger Einwilligung; Transaktionsnachrichten ohne. | 4 |
| NOT-009 | OUT_OF_SCOPE | Newsletter/Marketing-Kampagnen. Stattdessen SHOULD: Export der Kontakte mit gültiger Einwilligung für ein externes Werkzeug (auditiert). | – |
| NOT-010 | MUST | Interne Warnungen an Owner/Manager: fehlgeschlagene Zahlung, fehlgeschlagener Druck, fehlgeschlagenes Backup, Bridge offline, Synchronisationsfehler (MON-010). | 1–4 |
| NOT-011 | SHOULD | Ruhezeiten für SMS (kein Versand nachts, außer bei kurzfristigen Ereignissen). | 4 |

## 10. Gruppen und Veranstaltungen (EVT)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| EVT-001 | MUST | Gruppenanfrage über Formular in `reservation-web` und intern erfassbar. | 5 |
| EVT-002 | MUST | Angaben: Kunde/Firma, Datum, Uhrzeit, Erwachsene, Kinder, gewünschte Räume, Privatveranstaltung ja/nein. | 5 |
| EVT-003 | MUST | Mindestumsatz und Raummiete. | 5 |
| EVT-004 | MUST | Menüvorschläge und Getränkepauschalen aus dem Artikelstamm. | 5 |
| EVT-005 | MUST | Angebot mit Versionen; eine versandte Version ist unveränderlich, Änderungen erzeugen eine neue Version. | 5 |
| EVT-006 | MUST | Fristen (Option, finale Gästezahl, Menüauswahl, Anzahlung) mit Erinnerungen. | 5 |
| EVT-007 | MUST | Digitale Annahme mit Nachweis (Version, Name, Zeitpunkt, IP soweit zulässig). | 5 |
| EVT-008 | MUST | Anzahlungen für Events (DEP-010). | 5 |
| EVT-009 | MUST | Auswahl pro Gast inkl. Allergien; XLSX-Auswahlliste. | 5 |
| EVT-010 | MUST | Produktionsliste, Servicebriefing und Tischplan für das Event. | 5 |
| EVT-011 | MUST | Abschlussrechnung: Übergabe in eine Bestellung, Verrechnung von Anzahlungen, Ausgleich bei Unterschreiten des Mindestumsatzes. | 5 |
| EVT-012 | SHOULD | Nachkalkulation (Angebot vs. Ist-Umsatz vs. Wareneinsatz ab Phase 6). | 5 |
| EVT-013 | MUST | PDF-Export von Angebot und Briefing. | 5 |
| EVT-014 | MUST | Bestätigte Events blockieren Räume/Kapazität in der Reservierung (RES-011). | 5 |

## 11. Produktionsplanung (PLN)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| PLN-001 | MUST | Produktionsaufgaben mit Station, Menge, Einheit, Fälligkeit, Verantwortlichem und Status. | 6 |
| PLN-002 | MUST | „Erledigt durch“ und Zeitstempel. | 6 |
| PLN-003 | MUST | Tablet-Ansicht und Druckansicht. | 6 |
| PLN-004 | MUST | Mengen aus bestätigten Events übernehmen. | 6 |
| PLN-005 | MUST | Rezeptskalierung auf die geplante Menge (nutzt STK-009). | 6 |
| PLN-006 | MUST | Mise-en-place-Listen aus Vorlagen (z. B. täglich je Station). | 6 |
| PLN-007 | SHOULD | Aufgabentypen Auftauen, Sous-vide, Regeneration mit typspezifischen Feldern (Start, Temperatur, Dauer, Hinweis). | 6 |
| PLN-008 | SHOULD | Mengenvorschlag aus erwarteten Gästen (Reservierungen) × historischem Verkaufsmix. | 6 |
| PLN-009 | SHOULD | Wiederkehrende Aufgaben. | 6 |
| PLN-010 | OUT_OF_SCOPE | Statistische/KI-gestützte Absatzprognosen. | – |

## 12. Lager, Rezepturen, Lieferanten (STK)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| STK-001 | MUST | Zutaten, Einheiten und Umrechnungen (allgemein und zutatenspezifisch, z. B. Stück ↔ g). | 6 |
| STK-002 | MUST | Lieferanten, Einkaufspreise je Gebinde, Preisverlauf. | 6 |
| STK-003 | MUST | Wareneingang mit und ohne Bestellung. | 6 |
| STK-004 | MUST | Lagerorte. | 6 |
| STK-005 | MUST | Mindestbestand mit Warnung. | 6 |
| STK-006 | MUST | Inventur: Zählliste, Zählung am Tablet, Soll/Ist, Abschluss erzeugt Korrekturbewegungen. | 6 |
| STK-007 | MUST | Schwund, Bruch und Personalessen als eigene Bewegungsarten. | 6 |
| STK-008 | MUST | Jede Bestandskorrektur verlangt Grund und Benutzer und wird auditiert; ohne Grund wird sie abgelehnt. | 6 |
| STK-009 | MUST | Rezepturen und Unterrezepturen mit Ausbeute und Portionen. | 6 |
| STK-010 | MUST | Garverlust und Produktionsverlust in der Mengen- und Kostenberechnung. | 6 |
| STK-011 | MUST | Theoretischer Verbrauch aus Verkäufen (inkl. Modifier mit Rezeptur). | 6 |
| STK-012 | MUST | Tatsächlicher Verbrauch aus Bestand, Eingängen und Inventur. | 6 |
| STK-013 | MUST | Wareneinsatz und Deckungsbeitrag je Artikel, Kategorie und Zeitraum. | 6 |
| STK-014 | SHOULD | Bestellvorschläge aus Mindestbestand und Verbrauch. | 6 |
| STK-015 | SHOULD | Lieferantenbestellungen als PDF/E-Mail. | 6 |
| STK-016 | SHOULD | CSV/XLSX-Import von Zutaten, Preisen, Rezepturen. | 6 |
| STK-017 | OUT_OF_SCOPE | Chargen und Haltbarkeit (spätere Erweiterung). | – |
| STK-018 | MUST | Festgelegte Bewertungsmethode für Lagerwert und Wareneinsatz (Vorschlag: gleitender Durchschnittspreis; Q-STK-02). | 6 |
| STK-019 | MUST | Mengenrechnung mit exakter Dezimalarithmetik, nie mit Fließkommazahlen. | 6 |

## 13. Mitarbeiter (STF)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| STF-001 | MUST | Mitarbeiterprofil, aktiv/inaktiv, Standortzuordnung. | 1 |
| STF-002 | MUST | Rollen und Rechte siehe PERM-*; PIN siehe AUTH-013. | 1 |
| STF-003 | MUST | Arbeitsbeginn, Arbeitsende, Pausen am POS erfassbar; Korrekturen nur als neue Einträge mit Grund. Ob dies gesetzlichen Anforderungen genügen muss, klärt Q-FUN-08. | 5 |
| STF-004 | SHOULD | Geplante Schichten (einfacher Plan, kein Personaleinsatz-Optimierer). | 5 |
| STF-005 | MUST | Auswertungen je Mitarbeiter: Umsatz, Stornos, Rabatte, Kassendifferenzen, Trinkgeld. | 3 |
| STF-006 | MUST | Audit-Auswertung je Mitarbeiter (AUD-005). | 3 |
| STF-007 | SHOULD | Export der Arbeitszeiten als CSV. | 5 |
| STF-008 | OUT_OF_SCOPE | Lohnabrechnung. | – |

## 14. Berichte (RPT)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RPT-001 | MUST | Umsatz nach Geschäftstag, Zeitraum, Raum, Tisch, Mitarbeiter, Artikel, Kategorie, Zahlungsart. | 3 |
| RPT-002 | MUST | Steuerbericht (je Satz: netto, Steuer, brutto). | 3 |
| RPT-003 | MUST | Trinkgeld, Rabatte, Stornos, Retouren, Rückerstattungen, Kassendifferenzen. | 3 |
| RPT-004 | MUST | Gästezahl, Durchschnittsbon, Umsatz pro Gast, Tischumschlag. | 3 |
| RPT-005 | MUST | Gutscheinverbindlichkeit zu einem Stichtag (VOU-015) und Anzahlungsbestand (DEP-011). | 3 |
| RPT-006 | MUST | Reservierungsauslastung, No-show-Quote, Reservierungsquellen. | 4 |
| RPT-007 | MUST | Wareneinsatz und Deckungsbeitrag (STK-013). | 6 |
| RPT-008 | MUST | Export jedes Berichts als CSV, XLSX und PDF. | 3 |
| RPT-009 | MUST | Berichte sind aus unveränderten Grunddaten reproduzierbar: gleicher Zeitraum und gleiche Berichtsversion ergeben dieselbe Prüfsumme. | 3 |
| RPT-010 | MUST | Finanzberichte nur mit `report.financial.view`. | 3 |
| RPT-011 | SHOULD | Vergleich mit Vorperiode/Vorjahr. | 3 |
| RPT-012 | SHOULD | Live-Übersicht des laufenden Tages im Backoffice. | 3 |

## 15. Datenübernahme (MIG)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| MIG-001 | SHOULD | Import des Artikelstamms (Kategorien, Artikel, Modifier, Preise) aus Lightspeed K-Series (Export oder API, Q-MIG-01). | 2 |
| MIG-002 | COULD | Import des Tischplans aus Lightspeed; sonst manuelle Erfassung. | 2 |
| MIG-003 | MUST | Import der Gäste mit Einwilligungsnachweisen aus Zenchef, soweit der Export es hergibt (Q-MIG-02). | 4 |
| MIG-004 | MUST | Import der zukünftigen Reservierungen aus Zenchef zum Umstellungszeitpunkt. | 4 |
| MIG-005 | MUST | Import offener Gutscheine mit Original-Code und Restwert als Eröffnungsbuchung im Ledger (VOU-016). | 3 |
| MIG-006 | OUT_OF_SCOPE | Übernahme historischer Umsätze; der Lightspeed-Export wird als Archiv aufbewahrt. | – |
| MIG-007 | MUST | Jeder Import wird zuerst in Staging geprobt und erzeugt einen Abgleichbericht (Anzahlen, Summen). | 2–4 |
| MIG-008 | MUST | Importe sind idempotent wiederholbar (gleiche Quelle → kein Duplikat). | 2–4 |

## 16. Nicht-funktionale Anforderungen (NFR)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| NFR-001 | MUST | POS-Aktion lokal < 200 ms (p95) auf dem Referenz-Tablet. | 2 |
| NFR-002 | MUST | Seitenwechsel < 1 s (p95). | 2 |
| NFR-003 | MUST | Küchenbon steht nach „Senden“ < 300 ms in der Druckwarteschlange der Bridge (LAN). | 2 |
| NFR-004 | MUST | Suche nach Gast oder Artikel < 500 ms (p95). | 2/4 |
| NFR-005 | MUST | Reservierungsverfügbarkeit < 1 s (p95). | 4 |
| NFR-006 | MUST | Touch-Ziele am POS mindestens 48 × 48 px; häufige Aktionen in höchstens 2 Tipps erreichbar. | 2 |
| NFR-007 | MUST | POS läuft auf iPad und Android-Tablet (Mindestversionen nach Q-HW-01). | 2 |
| NFR-008 | MUST | Kernablauf des Widgets (Suchen, Buchen, Ändern, Stornieren) per Tastatur bedienbar, mit Screenreader-Beschriftungen und ohne kritische axe-Befunde. | 4 |
| NFR-009 | SHOULD | `reservation-web` erfüllt WCAG 2.1 AA vollständig (manuelle Prüfung). | 4 |
| NFR-010 | MUST | Langsame/instabile Netzwerke: Zeitlimits, Wiederholung mit gleichem Idempotenzschlüssel, keine blockierenden Dialoge ohne Abbruchmöglichkeit. | 2 |
| NFR-011 | MUST | Klarer Status jeder kritischen Aktion (gesendet, gedruckt, bezahlt, fehlgeschlagen). | 2 |
| NFR-012 | SHOULD | Verfügbarkeit der Cloud-Dienste ≥ 99,5 % pro Monat (Restaurantbetrieb läuft bei Ausfall über die Bridge weiter). | 8 |
| NFR-013 | MUST | Backoffice nutzbar auf Desktop und Tablet; unterstützte Browser: jeweils aktuelle und vorherige Version von Chrome, Safari, Firefox, Edge. | 1 |
| NFR-014 | MUST | Spitzenlast: 3 × erwartete Last eines Samstagabends ohne Verletzung von NFR-001 bis NFR-005 (Werte werden mit Q-OPS-03 konkretisiert). | 8 |
