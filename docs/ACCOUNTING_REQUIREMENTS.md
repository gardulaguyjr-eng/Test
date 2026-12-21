# BOHO OS – Anforderungen an Rechnungen, Steuern, Bargeld und Buchhaltungsexport

Stand: 2026-12-19 · Status: **Entwurf** · Alle rechtlichen und steuerlichen Punkte
werden vom Betreiber und seinem Fiduciaire bestätigt. Dieses Dokument enthält
**keine** Steuersätze; sie werden ausschließlich konfiguriert.

## 1. Grundsätze

1. Finanzielle Datensätze werden nie gelöscht oder verändert (DB-007).
2. Korrekturen nur durch Storno, Gegenbuchung oder Gutschrift mit Bezug zum Original.
3. Belegnummern sind je Nummernkreis eindeutig, fortlaufend und lückenlos.
4. Jeder Nummernkreis hat genau **eine** Vergabestelle (Bridge eines Standorts oder Cloud).
5. Beträge in Cent (Ganzzahl), Steuersätze in Basispunkten.
6. Jeder Beleg enthält einen vollständigen Snapshot; Berichte rechnen nur aus diesen Daten.

## 2. Rechnungen und Belege (INV)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| INV-001 | MUST | Zwischenrechnung: deutlich als „Zwischenrechnung – keine Rechnung“ gekennzeichnet, ohne Nummer aus einem Rechnungskreis, beliebig oft druckbar (Zähler wird protokolliert). | 3 |
| INV-002 | MUST | Endgültiger Beleg je Bestellung oder je Teilrechnung. | 3 |
| INV-003 | MUST | Teilen: nach Sitzplatz, nach Artikeln (auch Bruchteile einer Position), gleichmäßig auf N Personen, nach frei gewähltem Betrag. Die Summe aller Teilbelege entspricht exakt der Bestellsumme; Rundungsreste nach dokumentierter Regel (Rest auf den letzten Teilbeleg). Die Steueraufteilung bei Betragsteilung erfolgt anteilig je Steuersatz (Verfahren bestätigt Q-LEG-12). | 3 |
| INV-004 | MUST | Belegnummer wird beim Abschluss vergeben; eindeutig, fortlaufend, lückenlos je Kreis; jede Vergabe in `NumberAllocation` nachgewiesen; täglicher automatischer Lückencheck. | 3 |
| INV-005 | MUST | Nummernkreise je Mandant, Standort und Belegart; Vergabestelle Bridge (Kassenbelege des Standorts) oder Cloud (Online-Verkäufe, Event-Abschlussrechnungen, die im Backoffice entstehen). Präfixe konfigurierbar. | 3 |
| INV-006 | MUST | Pflichtangaben nach Vorgabe des Fiduciaire (Q-LEG-02); Belegvorlage prüft beim Abschluss, dass alle Pflichtfelder gefüllt sind. | 3 |
| INV-007 | MUST | Firmenrechnung mit Name, Anschrift und MwSt.-Nummer des Kunden; Angaben vor Abschluss erfassbar; nach Abschluss nur über Gutschrift + neue Rechnung. | 3 |
| INV-008 | MUST | PDF-Erzeugung, Druck (PRT-013) und E-Mail-Versand (Warteschlange, auch nach Internetausfall). | 3 |
| INV-009 | MUST | Unveränderbares Archiv: gespeicherter Beleg-Snapshot + Hash; jedes erneute Ausgeben ist ein **Duplikat** mit Kennzeichnung und laufender Duplikatnummer. | 3 |
| INV-010 | MUST | Storno eines Belegs = vollständige Gutschrift mit Verweis auf das Original; ein neuer korrekter Beleg erhält eine neue Nummer. | 3 |
| INV-011 | MUST | Teilgutschrift für einzelne Positionen oder Beträge. | 3 |
| INV-012 | MUST | Korrekturen nach dem Tagesabschluss werden im aktuellen Geschäftstag gebucht; abgeschlossene Tage und Z-Berichte bleiben unverändert. | 3 |
| INV-013 | MUST | Rückerstattungen sind immer mit einer Gutschrift verknüpft (PAY-011). | 3 |
| INV-014 | COULD | Rundung des Barbetrags (z. B. auf 5 Cent), falls gewünscht; Standard: keine Rundung. | 3 |
| INV-015 | SHOULD | Belegsprache wählbar (I18N-007). | 3 |
| INV-016 | COULD | Strukturierte E-Rechnung (z. B. Peppol) für Firmenkunden, abhängig von Q-LEG-07. | 8 |
| INV-017 | MUST | Belege im Schulungsmodus haben keine echte Nummer, sind als „TRAINING – kein Beleg“ gekennzeichnet und fließen in keinen Bericht/Export. | 3 |
| INV-018 | SHOULD | Trinkgeld auf dem Beleg ausweisen. | 3 |
| INV-019 | SHOULD | Offene Posten: Rechnung an Firmenkunden mit späterer Zahlung (Überweisung); Liste offener Forderungen; Zuordnung eingehender Zahlungen durch Berechtigte. | 3 |
| INV-020 | MUST | Ein Beleg kann erst abgeschlossen werden, wenn die Summe der erfolgreichen Zahlungen den Betrag deckt oder der Rest als offener Posten (INV-019) gebucht ist. | 3 |

## 3. Steuern (TAX)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| TAX-001 | MUST | Steuerklassen und Steuersätze mit Gültigkeitszeitraum nur über Konfiguration; kein Steuersatz im Code. | 2 |
| TAX-002 | MUST | Ermittlung des Satzes aus Steuerklasse des Artikels, Verkaufsart (vor Ort / Take-away) und Leistungsdatum. | 2 |
| TAX-003 | MUST | Bruttopreise sind führend; Netto und Steuer werden berechnet. | 2 |
| TAX-004 | MUST | Rundungsregel konfigurierbar: je Beleg und Steuersatz (Standard, bestätigt durch Fiduciaire, DEC-063) oder je Position (Q-LEG-04). | 3 |
| TAX-005 | MUST | Menüs/Combos mit Bestandteilen unterschiedlicher Steuersätze: Aufteilung des Menüpreises nach konfigurierbarem Verfahren (Standard: anteilig nach Einzelpreisen der Bestandteile, bestätigt durch Fiduciaire, DEC-063; Q-LEG-13). | 2/3 |
| TAX-006 | MUST | Steuerzusammenfassung je Beleg (Satz, Netto, Steuer, Brutto) und je Geschäftstag. | 3 |
| TAX-007 | MUST | Steuerexport je Zeitraum (CSV) als Teil von ACC-001. | 3 |
| TAX-008 | MUST | Nicht steuerbare bzw. besonders zu behandelnde Vorgänge konfigurierbar: Gutscheinverkauf (Einzweck/Mehrzweck), Anzahlungen, Trinkgeld (Q-LEG-03, Q-LEG-08). | 3 |
| TAX-009 | MUST | Rabatte mindern die Bemessungsgrundlage anteilig je Steuersatz der rabattierten Positionen. | 3 |
| TAX-010 | MUST | Belege behalten den zum Ausstellungszeitpunkt gültigen Satz (Snapshot). | 3 |
| TAX-011 | MUST | Testkatalog der Steuerberechnung (mindestens 50 Fälle: Rabatte, Menüs, Teilung, Take-away, Satzwechsel zum Stichtag) wird vom Fiduciaire freigegeben und ist Teil der CI. | 3 |

## 4. Bargeld, Kassensitzung, Tagesabschluss (CASH)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| CASH-001 | MUST | Kassen je Standort; Kassensitzung öffnen mit Anfangsbestand und verantwortlicher Person. | 3 |
| CASH-002 | MUST | Modus gemeinsame Kassenlade. | 3 |
| CASH-003 | SHOULD | Modus Kellner-Portemonnaie (jeder Mitarbeiter rechnet eigene Sitzung ab), abhängig von Q-OPS-05. | 3 |
| CASH-004 | MUST | Barverkäufe und Bar-Erstattungen werden automatisch der offenen Sitzung zugebucht. | 3 |
| CASH-005 | MUST | Bareinlagen und Barausgaben mit Grund und optionalem Beleg. | 3 |
| CASH-006 | MUST | Erwarteter Bestand = Anfangsbestand + Barverkäufe − Bar-Erstattungen + Einlagen − Ausgaben − Trinkgeld-Auszahlungen. | 3 |
| CASH-007 | MUST | Zählung nach Stückelung, gezählter Bestand, Differenz; Sitzungsabschluss mit Bericht; erneuter Ausdruck als gekennzeichnetes Duplikat. | 3 |
| CASH-008 | SHOULD | X-Bericht (Zwischenstand ohne Abschluss). | 3 |
| CASH-009 | MUST | Korrekturen ausschließlich als neue Buchung (`CORRECTION`) mit Grund. | 3 |
| CASH-010 | MUST | Schublade ohne Verkauf öffnen nur mit `cash.drawer.open`, wird gebucht und auditiert. | 3 |
| CASH-011 | MUST | Tagesabschluss je Standort und Geschäftstag: verlangt geschlossene Kassensitzungen; offene Bestellungen blockieren (Standard) oder werden mit Warnung und Audit in den nächsten Tag übernommen (konfigurierbar). | 3 |
| CASH-012 | MUST | Z-Bericht mit fortlaufender Nummer je Standort, unveränderlichem Snapshot und Hash; Inhalt: Umsätze je Steuersatz, Zahlungsarten, Stornos, Rabatte, Rückerstattungen, Trinkgeld, Kassendifferenzen, Gästezahl, Belegnummernbereich. | 3 |
| CASH-013 | SHOULD | Trinkgeld-Auszahlung aus der Kasse an Mitarbeiter. | 3 |
| CASH-014 | SHOULD | Bewegung Tresor/Bank (Abschöpfung) als eigene Buchungsart. | 3 |
| CASH-015 | MUST | Jede Kassenaktion speichert Mitarbeiter, Gerät, Zeitpunkt und ist auditiert. | 3 |

## 5. Buchhaltungsexport (ACC)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| ACC-001 | MUST | Export folgender Daten je Zeitraum: Belege, Gutschriften, Zahlungen, Zahlungsarten, Steuergruppen, Tagesabschlüsse, Bargeldbewegungen, Gutscheinbewegungen, Anzahlungsbewegungen, Trinkgeld. | 3 (Basis), 8 (final) |
| ACC-002 | MUST | CSV (UTF-8, Trennzeichen und Dezimalformat konfigurierbar) mit dokumentiertem, versioniertem Datenformat (`docs/compliance/accounting-export-format.md`). | 3 |
| ACC-003 | MUST | Kontenzuordnung konfigurierbar: Erlöskonten je Steuersatz/Kategorie, Konten je Zahlungsart, Verbindlichkeitskonten für Gutscheine/Anzahlungen, Trinkgeld, Kassendifferenzen. | 8 |
| ACC-004 | MUST | Export nach Geschäftstag-Zeitraum; derselbe Export ist wiederholbar und liefert identische Dateien (Prüfsumme). | 3 |
| ACC-005 | MUST | Jeder Export wird auditiert (wer, wann, Zeitraum, Prüfsumme). | 3 |
| ACC-006 | MUST | Kontrollsummen (Anzahl Datensätze, Summen je Datei) in einer Begleitdatei. | 3 |
| ACC-007 | COULD | Spezifisches Importformat der Buchhaltungssoftware des Fiduciaire. | 8 |
| ACC-008 | MUST | Aufbewahrung aller exportrelevanten Daten gemäß gesetzlicher Frist (Q-LEG-06, Vorschlag 10 Jahre – zu bestätigen). | 1 |
| ACC-009 | SHOULD | Periodensperre: Nach Freigabe eines Zeitraums durch ACCOUNTING landen Korrekturen im nächsten offenen Zeitraum. | 8 |
| ACC-010 | MUST | Das endgültige Format wird mit dem Fiduciaire abgestimmt und schriftlich abgenommen (Abnahmekriterium Phase 8). | 8 |

## 6. Rechtliche Klärungspunkte

| Thema | Frage | ID |
|---|---|---|
| Fiskalisierung | Pflicht zu zertifizierter Kasse in Luxemburg zum Startzeitpunkt? | Q-LEG-01 |
| Pflichtangaben | Inhalt von Kassenbeleg und Rechnung | Q-LEG-02 |
| Steuerzuordnung | Sätze für Speisen vor Ort, Take-away, Getränke, Gutscheine, Raummiete | Q-LEG-03 |
| Rundung | je Beleg/Satz (bestätigt, DEC-063) | Q-LEG-04 |
| Nummernkreise | Struktur, Notfallablauf ohne Nummer | Q-LEG-05 |
| Aufbewahrung | Fristen je Datenart | Q-LEG-06 |
| E-Rechnung | Pflicht für Firmenkunden? | Q-LEG-07 |
| Trinkgeld | steuerliche Behandlung | Q-LEG-08 |
| Teilung nach Betrag | Steueraufteilung | Q-LEG-12 |
| Menüs mit Mischsätzen | anteilig nach Einzelpreisen (bestätigt, DEC-063) | Q-LEG-13 |
