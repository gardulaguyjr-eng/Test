# Beleglogik: Teilen, Beleg-Snapshot, Gutschrift

Stand: Phase 3, Modul 3.1 · Code: `packages/domain/src/billing` (Fassade `@boho/receipt-engine`)

Die Regeln sind reine Funktionen und laufen identisch auf Kasse, Bridge und Cloud (ARC-009). Beträge
sind ganze Cent (DB-004), Anteile exakte Brüche (DB-006). Belegnummer, Zeitpunkt und Hash setzt die
Bridge (DEC-064, Modul 3.3).

## 1. Abrechenbare Positionen

`billableLines(order)` liefert je Position mit aktiver Menge (bestellt − storniert − retourniert):

- Betrag vor Rabatt, Rabatt (Positionsrabatt + anteiliger Bestellrabatt, verteilt nach größten Resten,
  TAX-009), Betrag nach Rabatt;
- Anteile je Steuerklasse: bei Menüs anteilig nach den Einzelpreisen der Bestandteile (DEC-063) oder
  ganz zur Klasse des Menüs (`MENU_TAX_CLASS`). Fehlt einem Bestandteil der Einzelpreis, gilt die
  Klasse des Menüs (K-51).

Die Summe aller Positionen ist exakt die Bestellsumme der Kasse (`orderTotals`).

## 2. Teilen (INV-003)

| Art | Funktion | Verfahren |
|---|---|---|
| ganze Rechnung / Rest | `billRemaining` | alle offenen Anteile |
| Sitzplatz | `billSeat` | alle offenen Positionen des Platzes |
| Artikel, auch Bruchteile | `billItems` | Anteil je Position als Bruch (z. B. 1/3 = eine von drei Einheiten, 1/6 = halbe Einheit von drei) |
| gleichmäßig auf N | `equalSplitAmounts` + `billAmount` | offener Rest in N Beträge, Unterschied höchstens 1 Cent |
| frei gewählter Betrag | `billAmount` | Betrag aus dem offenen Rest |

**Exaktheit.** Bei Positionen werden Betrag und Rabatt je Position *kumulativ* gerundet:
Anteil = gerundet(Betrag × (bisher + neu)) − gerundet(Betrag × bisher). Die letzte Teilrechnung einer
Position nimmt den exakten Rest. Die Klassenanteile einer Teilrechnung werden nach dem offenen Rest je
Klasse verteilt. Bei Teilung nach Betrag wird der Betrag anteilig nach den offenen Beträgen je Klasse
aufgeteilt (Q-LEG-12, DEC-065). Ergebnis: Über alle Teilbelege stimmt die Summe je Steuerklasse und
insgesamt auf den Cent; kein Betrag und kein Rabatt wird negativ. Ein Zufallstest mit 2 000 Bestellungen
und Teilungsfolgen prüft das (TST-054).

**Reihenfolge.** Nach einer Teilrechnung nach Betrag folgen nur noch Teilrechnungen nach Betrag; eine
Positionsauswahl wäre sonst nicht mehr eindeutig.

**Stand der Abrechnung** (`billingProgress`) wird aus den bereits ausgegebenen, nicht stornierten
Teilbelegen berechnet, nie separat gespeichert (DB-016). Positionen, die schon teilweise abgerechnet
sind, darf die Bridge nicht mehr ändern oder stornieren; Korrektur nur über Gutschrift (Modul 3.3).

## 3. Belegzeilen und Steuerzusammenfassung

`invoiceLinesFromPart` erzeugt die Zeilen mit dem Steuersatz je Klasse zum Leistungsdatum und zur
Verkaufsart (Tisch und Theke = vor Ort, Take-away getrennt; TAX-002, TAX-010). `invoiceTotals` bildet die
Zusammenfassung je Satz (TAX-006) nach dem eingestellten Verfahren: Standard je Beleg und Satz
(`PER_RATE`, DEC-063), alternativ je Position (`PER_LINE`).

Der Beleg-Snapshot `InvoiceSnapshot` (Schema 1) enthält zusätzlich Nummer und Nummernkreis, Schulungs-
kennzeichen, Standort, Geschäftstag, Zeitpunkt, Mitarbeiter, Gerät, Bestellbezug, Teilungsart, Bezug
einer Gutschrift, Aussteller- und Kundendaten (Q-LEG-02, Q-LEG-11), Zahlungen und Trinkgeld (INV-018) und
den Hash des vorigen Belegs desselben Kreises. Sichtbare Texte stehen nicht im Snapshot, sondern in den
Übersetzungen.

## 4. Gutschriften (INV-010, INV-011)

`creditNoteLines(original, bisherigeGutschriften, auswahl)`: voll, je Position (mit Bruchteil) oder über
einen Betrag. Die Zeilen sind negativ und behalten die Steuersätze des Originals (TAX-010). Die Summe
aller Gutschriften übersteigt den Beleg nie; eine Gutschrift wird nicht erneut gutgeschrieben.

## 5. Prüfsumme (INV-009)

`canonicalJson` erzeugt eine eindeutige Zeichenkette (Schlüssel sortiert, nur ganze Zahlen, Unicode NFC).
Bridge und Cloud bilden daraus SHA-256 über `{ previousHash, snapshot }`; so entsteht je Nummernkreis
eine Kette, in der jede nachträgliche Änderung auffällt.

## 6. Steuer-Testkatalog (TAX-011)

58 Fälle in zehn Bereichen. Die Erwartungswerte rechnet `scripts/tax-catalog/generate.py` unabhängig in
Python mit `decimal`; der Test `tax-catalog.test.ts` vergleicht sie mit `@boho/domain`. Lesbare Fassung
für den Fiduciaire mit Feld zum Abhaken: `docs/compliance/tax-test-catalog.md`. Nach einer Änderung der
Fälle: `python3 scripts/tax-catalog/generate.py`.

## 7. Zahlungen (Modul 3.2)

Code: `packages/domain/src/finance/payment.ts`.

| Regel | Umsetzung |
|---|---|
| Zahlungsarten (PAY-004) | `CASH`, `CARD`, `CARD_MANUAL`, `VOUCHER`, `DEPOSIT`, `TRANSFER`, `EXTERNAL`; ohne Internet nur `CASH`, `CARD_MANUAL`, `EXTERNAL` (PAY-015, DEC-016) |
| Zustände (PAY-005) | `CREATED → PENDING → SUCCEEDED / FAILED / CANCELLED`, `UNKNOWN` bei unklarem Ausgang, `SUCCEEDED → PARTIALLY_REFUNDED → REFUNDED` |
| Nur vorwärts (PAY-008) | Eine ältere oder doppelte Meldung wird ignoriert (`STALE`, `SAME`). Ein Widerspruch zweier Endzustände (z. B. `FAILED`, dann `SUCCEEDED`) wird abgewiesen und muss geklärt werden. |
| Deckung (PAY-009, INV-020) | Bezahlt = Summe der Zahlungen mit Geldbewegung; ein Beleg ist abschließbar, wenn er gedeckt ist und kein Versuch mehr offen ist. |
| Trinkgeld (PAY-010) | getrennt vom Belegbetrag; bei Bar aus dem gegebenen Betrag, der Rest ist Rückgeld. |
| Erstattung (PAY-011) | höchstens gezahlter Betrag inkl. Trinkgeld abzüglich bisheriger Erstattungen. |

## 8. Kasse und Berichte (Modul 3.2)

Code: `packages/domain/src/finance/cash.ts`, `report.ts`.

Erwarteter Bestand = Anfangsbestand + Barverkäufe − Bar-Erstattungen + Einlagen − Ausgaben −
Trinkgeld-Auszahlungen − Abschöpfungen ± Korrekturen (CASH-006, CASH-009, CASH-014). Einlage, Ausgabe,
Abschöpfung, Korrektur und Öffnen ohne Verkauf brauchen einen Grund. Gezählt wird nach Stückelung
(Euro-Münzen und -Scheine, je Mandant änderbar); Differenz = gezählt − erwartet.

`dayReport` bildet den Inhalt von X- und Z-Bericht (CASH-008, CASH-012) aus den Belegen des
Geschäftstags. Gäste zählen je Bestellung einmal, auch bei mehreren Teilbelegen. Stornos und Retouren
vor Belegausgabe kommen aus den Bestellungen (`voidStats`). Gleiche Grunddaten ergeben in jeder
Reihenfolge denselben Bericht (RPT-009). Fortlaufende Z-Nummer, Snapshot und Hash setzt die Bridge
(Modul 3.9).

## 9. Belege und Bargeld auf der Bridge (Modul 3.3)

**Kassenbefehle** laufen durch denselben Zustandsautomaten wie Bestellungen (`packages/domain/src/register`):
`bill.open`, `bill.cancel`, `bill.provisional`, `bill.issue`, `payment.add` (Bar, Karte manuell, extern),
`payment.void`, `order.close`, `invoice.credit`, `invoice.duplicate`, `cash.open`, `cash.movement`, `cash.close`.

- **Sperren:** Solange ein offener Teilbeleg existiert, sind die betroffenen Positionen gesperrt
  (`ORDER_IN_BILLING`). Ein Tisch kann während einer Teilzahlung verschoben werden; die Positionen bleiben
  beim Beleg (Szenario 8).
- **Fakten der Bridge (`FinanceStamp`):** Steuersätze zum Geschäftstag, Geschäftstag, Kasse, Schulungsmodus,
  Aussteller, Nummernkreise, Tischstatus nach Abschluss, Belegsprache und bei Gutschrift/Duplikat das
  Original. Die Bridge setzt sie in den Umschlag; ein Gerät darf keinen Stempel senden (wird abgewiesen).
  Journal und Cloud übernehmen den Stempel, dadurch ist die Wiederholung deterministisch (OFF-019).
- **Nummern:** Präfix + 6-stelliger Zähler je Nummernkreis (Beleg, Rechnung, Gutschrift); Vergabe nur im
  Zustandsautomaten, also streng fortlaufend in Journalreihenfolge. Schulungsbelege erhalten keine Nummer.
- **Prüfwertkette:** `hash = SHA-256(kanonisches JSON des Snapshots inkl. previousHash)` je Nummernkreis.
- **Archiv:** SQLite-Tabelle `invoices` (Migration 2) mit eindeutiger Nummer, Folge und Prüfwert; Trigger
  verhindern UPDATE und DELETE. Vor jeder Migration einer bestehenden Datei legt die Bridge eine Kopie
  `*.pre-v{n}-{zeit}.sqlite` an (Regel 32).
- **Bargeld:** Barzahlung braucht eine offene Kassensitzung der Kasse des Geräts; Betrag + Trinkgeld werden
  als Verkauf gebucht, die Schublade öffnet (ESC p). Entnahmen über den erwarteten Bestand werden abgewiesen;
  eine Differenz beim Abschluss braucht einen Grund (CASH-007).
- **Druck:** Beleg, Zwischenrechnung, Duplikat (mit Zählnummer) und Kassenabschluss über die bestehende
  Druckwarteschlange. Eine Wiederholung nach unklarem Ausgang druckt als Duplikat, nie als zweites Original.
- **Rechte:** `invoice.view` (SERVICE nur Belege des laufenden Geschäftstags), `invoice.correct` und
  `payment.refund` für Gutschriften und Erstattungen, `invoice.reprint` für Duplikate, `cash.drawer.open`
  für Öffnen ohne Verkauf.
