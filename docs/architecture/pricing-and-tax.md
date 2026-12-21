# Preis- und Steuerermittlung

Stand: 2026-12-20 · Phase 2, Modul 2.1 · Code: `packages/domain/src/{pricing,tax,schedule,rounding}.ts`,
Fassaden `packages/pricing-engine`, `packages/tax-engine` (DEC-004) · Tests: `packages/domain/src/pricing.test.ts` (TST-042)

Alle Funktionen sind rein und ohne Seiteneffekte. Sie laufen unverändert auf Tablet (Browser), Bridge
und Cloud (ARC-009); deshalb nutzt `domain` nur Web-Standard-APIs (z. B. `globalThis.crypto` für UUIDv7).

## Grundsätze

| Regel | Umsetzung |
|---|---|
| Geld | ganzzahlige Cent, Zwischenrechnungen über BigInt (DB-004) |
| Sätze/Prozente | ganzzahlige Basispunkte, 1 % = 100 (DB-005) |
| Rundung | kaufmännisch, halb von null weg |
| Brutto führend | Steuer = Brutto × Satz / (10 000 + Satz), Netto = Brutto − Steuer (TAX-003) |
| Verteilung | Methode der größten Reste; Summe der Anteile immer exakt; bei Gleichstand der frühere Eintrag |
| Fehler | fachliche Fehler als `DomainError` mit stabilem Code; die Logik rät nie |

## Preisliste wählen (CAT-009, CAT-010)

1. Gültig sind Listen, deren Verkaufsart passt (`ANY` oder gleich), deren Bereichsliste leer ist oder den
   Bereich enthält, deren Gültigkeitszeitraum (Ortsdatum, beide Grenzen einschließlich) und deren
   Zeitfenster zum **Zeitpunkt der Positionserfassung** passen.
2. Reihenfolge: höhere Priorität → spezifischer (Bereich zählt 2, Verkaufsart 1) → kleinere ID.
3. Eine Liste ohne Eintrag für den Artikel wird übersprungen (Happy Hour nur für einige Artikel).
4. Varianten (CAT-003): zuerst ein Preis genau für die Variante in irgendeiner gültigen Liste, erst dann
   der Artikelpreis ohne Variante. So erbt eine XL-Variante nie den Grundpreis einer Take-away-Liste.
5. Kein Preis → `null` = nicht verkäuflich.

Zeitfenster: Wochentage ISO (1 = Montag), Ortszeit des Standorts, Beginn einschließlich, Ende
ausschließlich. Ein Fenster mit Beginn nach Ende läuft über Mitternacht und gehört zum Starttag
(„Freitag 23:00–02:00“ gilt auch Samstag 01:30). Sommer-/Winterzeit wird über die IANA-Zeitzone berücksichtigt.

## Steuersatz (TAX-001, TAX-002)

Satz = f(Steuerklasse, Verkaufsart, Leistungsdatum). Eine Regel für die konkrete Verkaufsart hat Vorrang
vor `ANY`. Keine passende Regel → `TAX_RATE_MISSING`; zwei gleichrangige → `TAX_RATE_AMBIGUOUS`.
`findOverlappingTaxRules` prüft Überschneidungen schon beim Speichern im Backoffice.

Steuerzusammenfassung: `PER_RATE` (Brutto je Satz summieren, einmal zerlegen; Standard, bestätigt durch Fiduciaire, DEC-063) oder
`PER_LINE`. Beispiel 3 × 2,50 € bei 17 %: `PER_RATE` 1,09 € Steuer, `PER_LINE` 1,08 €. Die Festlegung trifft
der Fiduciaire vor Phase 3.

## Modifier (CAT-004, POS-012)

Gruppe mit `minSelect` (≥ 1 = Pflicht) und `maxSelect`; Option mit Aufpreis (auch negativ, z. B. „ohne
Beilage“) und Höchstmenge (Standard 1). Die Prüfung liefert alle Verstöße (`BELOW_MIN`, `ABOVE_MAX`,
`OPTION_QUANTITY_EXCEEDED`, `UNKNOWN_GROUP`, `UNKNOWN_OPTION`, `INVALID_QUANTITY`), damit das POS sie
gemeinsam anzeigen kann. Ein Einzelpreis inklusive Modifier darf nicht negativ werden.

## Rabatte (POS-015, PERM-004)

Prozent (Basispunkte) oder Betrag; „offert“ = 100 %. Der Rabatt ist nie höher als der Betrag.
Grenze je Rolle über `maxDiscountBp`: Prozentrabatte werden am Satz, Betragsrabatte an ihrem
aufgerundeten Anteil am Betrag gemessen. Bestellrabatte werden proportional auf die Positionen verteilt,
damit die Steueraufteilung je Satz stimmt.

## Menüs (CAT-006, POS-013, TAX-005)

Preisregel `FIXED` oder `SUM_OF_COMPONENTS` (± Anpassung), jeweils plus Slot-Aufpreise und Modifier der
Bestandteile. Steueraufteilung (DEC-054, bestätigt durch Fiduciaire in DEC-063): `PROPORTIONAL_REFERENCE_PRICE` verteilt
den Menüpreis anteilig nach den Einzelpreisen der Bestandteile auf deren Steuerklassen; Alternative
`MENU_TAX_CLASS`. Haben alle Bestandteile keinen Einzelpreis, gilt die Klasse des Menüartikels.

## Verfügbarkeit (CAT-011, CAT-012)

Reihenfolge der Gründe: `INACTIVE` → `SOLD_OUT` → `OUT_OF_PERIOD` → `OUT_OF_HOURS`.
