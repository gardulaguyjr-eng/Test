# Steuer-Testkatalog (TAX-011, TST-041)

Stand: erzeugt von `scripts/tax-catalog/generate.py` · Status: **zur Prüfung durch den Fiduciaire**

Der Katalog prüft die **Rechenregeln** der Kasse: Zerlegung Brutto → Netto/Steuer, Rundung je Beleg und
Satz (DEC-063; zum Vergleich auch je Position), Rabatte je Satz (TAX-009), Menüs mit mehreren Sätzen
(TAX-005, anteilig nach Einzelpreisen), vor Ort und Take-away (TAX-002), Satzwechsel nach Leistungsdatum
(TAX-010) und Teilung von Rechnungen (INV-003). Jeder Fall läuft in der CI; Abweichungen stoppen den Build.

Annahmen (bitte bestätigen oder korrigieren):

- Bruttopreise sind führend; Steuer = Brutto × Satz / (100 % + Satz), kaufmännisch auf den Cent gerundet.
- Die Sätze 3/8/14/17 % und der befristete Wechsel (Beispiel: 2023 mit 7/13/16 %) dienen nur der Prüfung.
  Die Zuordnung der Artikel zu den Klassen ist offen (Q-LEG-03).
- Klasse „KVA“ hat zur Prüfung der Verkaufsart vor Ort 3 % und Take-away 8 % (Annahme).
- Rabatte werden anteilig nach Beträgen auf die Positionen verteilt (größte Reste, 1-Cent-Reste an den
  größten Rest; bei Gleichstand die frühere Position).
- Teilung nach Betrag: Der Betrag wird anteilig nach den offenen Beträgen je Satz aufgeteilt (Q-LEG-12).

Geldbeträge in Euro. Je Teilbeleg: Satz, Brutto, Netto, Steuer.

## Einzelposition

### A01 – 18.50 € in Klasse 3 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | **Summe** | **18,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A02 – 1.03 € in Klasse 3 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 1,03 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 1,03 | 1,00 | 0,03 |
| 1 | **Summe** | **1,03** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A03 – 15.45 € in Klasse 3 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 15,45 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 15,45 | 15,00 | 0,45 |
| 1 | **Summe** | **15,45** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A04 – 24.00 € in Klasse 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 24,00 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **24,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A05 – 1.17 € in Klasse 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 1,17 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 1,17 | 1,00 | 0,17 |
| 1 | **Summe** | **1,17** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A06 – 6.50 € in Klasse 8 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 6,50 € (Klasse 8 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 8 % | 6,50 | 6,02 | 0,48 |
| 1 | **Summe** | **6,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A07 – 10.00 € in Klasse 14 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 10,00 € (Klasse 14 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 14 % | 10,00 | 8,77 | 1,23 |
| 1 | **Summe** | **10,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A08 – 0.01 € in Klasse 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 0,01 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 0,01 | 0,01 | 0,00 |
| 1 | **Summe** | **0,01** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A09 – 999.99 € in Klasse 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 999,99 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 999,99 | 854,69 | 145,30 |
| 1 | **Summe** | **999,99** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### A10 – 0.05 € in Klasse 3 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 0,05 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 0,05 | 0,05 | 0,00 |
| 1 | **Summe** | **0,05** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Mehrere Sätze

### B01 – Speise 3 % und Wein 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 37,00 | 35,92 | 1,08 |
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **61,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### B02 – vier Sätze

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 12,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 7,90 € (Klasse 8 %)
- l3: 1 × Artikel 3 à 15,00 € (Klasse 14 %)
- l4: 1 × Artikel 4 à 33,00 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 12,50 | 12,14 | 0,36 |
| 1 | 8 % | 7,90 | 7,31 | 0,59 |
| 1 | 14 % | 15,00 | 13,16 | 1,84 |
| 1 | 17 % | 33,00 | 28,21 | 4,79 |
| 1 | **Summe** | **68,40** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### B03 – viele kleine Beträge 17 %

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 3,33 € (Klasse 17 %)
- l2: 1 × Artikel 2 à 3,33 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 3,33 € (Klasse 17 %)
- l4: 1 × Artikel 4 à 3,33 € (Klasse 17 %)
- l5: 1 × Artikel 5 à 3,33 € (Klasse 17 %)
- l6: 1 × Artikel 6 à 3,33 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 19,98 | 17,08 | 2,90 |
| 1 | **Summe** | **19,98** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### B04 – Menge 7 zu 2,85 €

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 7 × Artikel 1 à 2,85 € (Klasse 17 %)
- l2: 3 × Artikel 2 à 4,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 13,50 | 13,11 | 0,39 |
| 1 | 17 % | 19,95 | 17,05 | 2,90 |
| 1 | **Summe** | **33,45** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### B05 – großer Beleg (Gruppe)

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 24 × Artikel 1 à 39,00 € (Klasse 3 %)
- l2: 9 × Artikel 2 à 36,00 € (Klasse 17 %)
- l3: 30 × Artikel 3 à 3,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 1 041,00 | 1 010,68 | 30,32 |
| 1 | 17 % | 324,00 | 276,92 | 47,08 |
| 1 | **Summe** | **1 365,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### B06 – 0-€-Position (Wasser offert per Preis 0)

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 0,00 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 18,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | **Summe** | **18,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Rundungsverfahren

### C01 – sechs Positionen 0,35 € zu 17 %, PER_RATE

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 0,35 € (Klasse 17 %)
- l2: 1 × Artikel 2 à 0,35 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 0,35 € (Klasse 17 %)
- l4: 1 × Artikel 4 à 0,35 € (Klasse 17 %)
- l5: 1 × Artikel 5 à 0,35 € (Klasse 17 %)
- l6: 1 × Artikel 6 à 0,35 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 2,10 | 1,79 | 0,31 |
| 1 | **Summe** | **2,10** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### C03 – drei Positionen 1,03 € zu 3 %, PER_RATE

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 1,03 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 1,03 € (Klasse 3 %)
- l3: 1 × Artikel 3 à 1,03 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 3,09 | 3,00 | 0,09 |
| 1 | **Summe** | **3,09** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### C02 – sechs Positionen 0,35 € zu 17 %, PER_LINE

vor Ort, Leistungsdatum 2026-12-21, Rundung je Position.

- l1: 1 × Artikel 1 à 0,35 € (Klasse 17 %)
- l2: 1 × Artikel 2 à 0,35 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 0,35 € (Klasse 17 %)
- l4: 1 × Artikel 4 à 0,35 € (Klasse 17 %)
- l5: 1 × Artikel 5 à 0,35 € (Klasse 17 %)
- l6: 1 × Artikel 6 à 0,35 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 2,10 | 1,80 | 0,30 |
| 1 | **Summe** | **2,10** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### C04 – drei Positionen 1,03 € zu 3 %, PER_LINE

vor Ort, Leistungsdatum 2026-12-21, Rundung je Position.

- l1: 1 × Artikel 1 à 1,03 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 1,03 € (Klasse 3 %)
- l3: 1 × Artikel 3 à 1,03 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 3,09 | 3,00 | 0,09 |
| 1 | **Summe** | **3,09** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Positionsrabatt

### D01 – 10 % auf Speise

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %), Rabatt 10 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 16,65 | 16,17 | 0,48 |
| 1 | **Summe** | **16,65** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### D02 – 15 % auf 3 × 4,50 €

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 3 × Artikel 1 à 4,50 € (Klasse 17 %), Rabatt 15 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 11,47 | 9,80 | 1,67 |
| 1 | **Summe** | **11,47** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### D03 – 2,00 € auf Wein

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 24,00 € (Klasse 17 %), Rabatt 2,00 €
- l2: 1 × Artikel 2 à 18,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 17 % | 22,00 | 18,80 | 3,20 |
| 1 | **Summe** | **40,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### D04 – 33,33 % auf 10,00 €

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 10,00 € (Klasse 14 %), Rabatt 33.33 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 14 % | 6,67 | 5,85 | 0,82 |
| 1 | **Summe** | **6,67** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### D05 – Betragsrabatt höher als Position wird begrenzt

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 3,00 € (Klasse 3 %), Rabatt 5,00 €
- l2: 1 × Artikel 2 à 7,00 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 7,00 | 5,98 | 1,02 |
| 1 | **Summe** | **7,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### D06 – Rabatt auf eine von zwei Klassen

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Artikel 1 à 18,50 € (Klasse 3 %), Rabatt 20 %
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 29,60 | 28,74 | 0,86 |
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **53,60** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Bestellrabatt

### E01 – 10 % auf Speise und Wein

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- Bestellrabatt: 10 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 33,30 | 32,33 | 0,97 |
| 1 | 17 % | 21,60 | 18,46 | 3,14 |
| 1 | **Summe** | **54,90** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### E02 – 5,00 € auf drei Sätze

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 37,00 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 21,60 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 9,00 € (Klasse 14 %)
- Bestellrabatt: 5,00 €

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 34,26 | 33,26 | 1,00 |
| 1 | 14 % | 8,34 | 7,32 | 1,02 |
| 1 | 17 % | 20,00 | 17,09 | 2,91 |
| 1 | **Summe** | **62,60** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### E03 – 1 Cent auf zwei Sätze

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 1,00 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 1,00 € (Klasse 17 %)
- Bestellrabatt: 0,01 €

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 0,99 | 0,96 | 0,03 |
| 1 | 17 % | 1,00 | 0,85 | 0,15 |
| 1 | **Summe** | **1,99** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### E04 – Positions- und Bestellrabatt zusammen

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Artikel 1 à 18,50 € (Klasse 3 %), Rabatt 10 %
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- Bestellrabatt: 3,00 €

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 31,56 | 30,64 | 0,92 |
| 1 | 17 % | 22,74 | 19,44 | 3,30 |
| 1 | **Summe** | **54,30** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### E05 – 7 % auf vier Sätze

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 12,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 7,90 € (Klasse 8 %)
- l3: 1 × Artikel 3 à 15,00 € (Klasse 14 %)
- l4: 1 × Artikel 4 à 33,00 € (Klasse 17 %)
- Bestellrabatt: 7 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 11,62 | 11,28 | 0,34 |
| 1 | 8 % | 7,35 | 6,81 | 0,54 |
| 1 | 14 % | 13,95 | 12,24 | 1,71 |
| 1 | 17 % | 30,69 | 26,23 | 4,46 |
| 1 | **Summe** | **63,61** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### E06 – Bestellrabatt höher als Summe wird begrenzt

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 5,00 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 5,00 € (Klasse 17 %)
- Bestellrabatt: 50,00 €

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | **Summe** | **0,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Offert

### F01 – Position offert (100 %)

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 8,50 € (Klasse 17 %), Rabatt 100 %
- l2: 1 × Artikel 2 à 18,50 € (Klasse 3 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | **Summe** | **18,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### F02 – ganze Bestellung offert

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 8,50 € (Klasse 17 %)
- l2: 1 × Artikel 2 à 18,50 € (Klasse 3 %)
- Bestellrabatt: 100 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | **Summe** | **0,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Menü

### G01 – Menü 45 € mit Wein, anteilig

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 45,00 € (Klasse 3 %); Bestandteile Vorspeise 12,00 € (Klasse 3 %), Hauptgang 28,00 € (Klasse 3 %), Wein 10,00 € (Klasse 17 %); Aufteilung anteilig nach Einzelpreisen

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 36,00 | 34,95 | 1,05 |
| 1 | 17 % | 9,00 | 7,69 | 1,31 |
| 1 | **Summe** | **45,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### G02 – Mittagsmenü 19,50 € mit Getränk

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 19,50 € (Klasse 3 %); Bestandteile Hauptgang 18,50 € (Klasse 3 %), Softdrink 3,50 € (Klasse 3 %), Kaffee 2,80 € (Klasse 3 %); Aufteilung anteilig nach Einzelpreisen

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 19,50 | 18,93 | 0,57 |
| 1 | **Summe** | **19,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### G03 – Menü mit Bier, ungerade Gewichte

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 19,99 € (Klasse 3 %); Bestandteile Burger 18,50 € (Klasse 3 %), Bier 4,50 € (Klasse 17 %); Aufteilung anteilig nach Einzelpreisen

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 16,08 | 15,61 | 0,47 |
| 1 | 17 % | 3,91 | 3,34 | 0,57 |
| 1 | **Summe** | **19,99** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### G04 – 2 Menüs mit Weinbegleitung

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Menü 1 à 89,00 € (Klasse 3 %); Bestandteile Vorspeise 16,00 € (Klasse 3 %), Hauptgang 34,00 € (Klasse 3 %), Dessert 11,00 € (Klasse 3 %), Weinbegleitung 36,00 € (Klasse 17 %); Aufteilung anteilig nach Einzelpreisen

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 111,94 | 108,68 | 3,26 |
| 1 | 17 % | 66,06 | 56,46 | 9,60 |
| 1 | **Summe** | **178,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### G05 – Menü mit 10 % Rabatt

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 45,00 € (Klasse 3 %), Rabatt 10 %; Bestandteile Vorspeise 12,00 € (Klasse 3 %), Hauptgang 28,00 € (Klasse 3 %), Wein 10,00 € (Klasse 17 %); Aufteilung anteilig nach Einzelpreisen

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 32,40 | 31,46 | 0,94 |
| 1 | 17 % | 8,10 | 6,92 | 1,18 |
| 1 | **Summe** | **40,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### G06 – Menü ganz zur Klasse des Menüs (Alternative)

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 45,00 € (Klasse 3 %); Bestandteile Vorspeise 12,00 € (Klasse 3 %), Wein 10,00 € (Klasse 17 %); Aufteilung ganz zur Menüklasse

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 45,00 | 43,69 | 1,31 |
| 1 | **Summe** | **45,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Verkaufsart

### H01 – Klasse KVA vor Ort

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 12,50 € (Klasse vor Ort 3 % / Take-away 8 %)
- l2: 1 × Artikel 2 à 4,50 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 12,50 | 12,14 | 0,36 |
| 1 | 17 % | 4,50 | 3,85 | 0,65 |
| 1 | **Summe** | **17,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### H02 – Klasse KVA Take-away

Take-away, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 12,50 € (Klasse vor Ort 3 % / Take-away 8 %)
- l2: 1 × Artikel 2 à 4,50 € (Klasse 17 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 8 % | 12,50 | 11,57 | 0,93 |
| 1 | 17 % | 4,50 | 3,85 | 0,65 |
| 1 | **Summe** | **17,00** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### H03 – Theke = vor Ort

Theke (vor Ort), Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 12,50 € (Klasse vor Ort 3 % / Take-away 8 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 12,50 | 12,14 | 0,36 |
| 1 | **Summe** | **12,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### H04 – Take-away mit Rabatt

Take-away, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 3 × Artikel 1 à 12,50 € (Klasse vor Ort 3 % / Take-away 8 %)
- Bestellrabatt: 10 %

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 8 % | 33,75 | 31,25 | 2,50 |
| 1 | **Summe** | **33,75** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Satzwechsel

### I01 – Leistungsdatum 2022-12-31

vor Ort, Leistungsdatum 2022-12-31, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 7,90 € (Klasse 8 %)
- l4: 1 × Artikel 4 à 15,00 € (Klasse 14 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 8 % | 7,90 | 7,31 | 0,59 |
| 1 | 14 % | 15,00 | 13,16 | 1,84 |
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **65,40** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### I02 – Leistungsdatum 2023-01-01

vor Ort, Leistungsdatum 2023-01-01, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 7,90 € (Klasse 8 %)
- l4: 1 × Artikel 4 à 15,00 € (Klasse 14 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 7 % | 7,90 | 7,38 | 0,52 |
| 1 | 13 % | 15,00 | 13,27 | 1,73 |
| 1 | 16 % | 24,00 | 20,69 | 3,31 |
| 1 | **Summe** | **65,40** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### I03 – Leistungsdatum 2023-12-31

vor Ort, Leistungsdatum 2023-12-31, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 7,90 € (Klasse 8 %)
- l4: 1 × Artikel 4 à 15,00 € (Klasse 14 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 7 % | 7,90 | 7,38 | 0,52 |
| 1 | 13 % | 15,00 | 13,27 | 1,73 |
| 1 | 16 % | 24,00 | 20,69 | 3,31 |
| 1 | **Summe** | **65,40** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### I04 – Leistungsdatum 2024-01-01

vor Ort, Leistungsdatum 2024-01-01, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 7,90 € (Klasse 8 %)
- l4: 1 × Artikel 4 à 15,00 € (Klasse 14 %)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 8 % | 7,90 | 7,31 | 0,59 |
| 1 | 14 % | 15,00 | 13,16 | 1,84 |
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **65,40** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Teilung

### J01 – nach Sitzplatz 1, dann Rest

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %), Platz 1
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %), Platz 2
- l3: 3 × Artikel 3 à 3,33 € (Klasse 3 %)
- l4: 1 × Artikel 4 à 4,50 € (Klasse 17 %), Platz 1
- Teilung: Platz 1 → Rest

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,50 | 17,96 | 0,54 |
| 1 | 17 % | 4,50 | 3,85 | 0,65 |
| 1 | **Summe** | **23,00** | | |
| 2 | 3 % | 9,99 | 9,70 | 0,29 |
| 2 | 17 % | 24,00 | 20,51 | 3,49 |
| 2 | **Summe** | **33,99** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J02 – nach Artikeln

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %), Platz 1
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %), Platz 2
- l3: 3 × Artikel 3 à 3,33 € (Klasse 3 %)
- l4: 1 × Artikel 4 à 4,50 € (Klasse 17 %), Platz 1
- Teilung: Artikel l2, l3 (1/3) → Rest

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 3,33 | 3,23 | 0,10 |
| 1 | 17 % | 24,00 | 20,51 | 3,49 |
| 1 | **Summe** | **27,33** | | |
| 2 | 3 % | 25,16 | 24,43 | 0,73 |
| 2 | 17 % | 4,50 | 3,85 | 0,65 |
| 2 | **Summe** | **29,66** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J03 – Bruchteile 1/3, 1/6, 1/6, 1/3 einer Position

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 3 × Artikel 1 à 9,99 € (Klasse 17 %)
- Teilung: Artikel l1 (1/3) → Artikel l1 (1/6) → Artikel l1 (1/6) → Artikel l1 (1/3)

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 9,99 | 8,54 | 1,45 |
| 1 | **Summe** | **9,99** | | |
| 2 | 17 % | 5,00 | 4,27 | 0,73 |
| 2 | **Summe** | **5,00** | | |
| 3 | 17 % | 4,99 | 4,26 | 0,73 |
| 3 | **Summe** | **4,99** | | |
| 4 | 17 % | 9,99 | 8,54 | 1,45 |
| 4 | **Summe** | **9,99** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J04 – gleichmäßig auf 3 Personen

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 33,33 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 20,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 10,01 € (Klasse 14 %)
- Teilung: gleichmäßig auf 3

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 11,11 | 10,79 | 0,32 |
| 1 | 14 % | 3,34 | 2,93 | 0,41 |
| 1 | 17 % | 6,67 | 5,70 | 0,97 |
| 1 | **Summe** | **21,12** | | |
| 2 | 3 % | 11,11 | 10,79 | 0,32 |
| 2 | 14 % | 3,33 | 2,92 | 0,41 |
| 2 | 17 % | 6,67 | 5,70 | 0,97 |
| 2 | **Summe** | **21,11** | | |
| 3 | 3 % | 11,11 | 10,79 | 0,32 |
| 3 | 14 % | 3,34 | 2,93 | 0,41 |
| 3 | 17 % | 6,66 | 5,69 | 0,97 |
| 3 | **Summe** | **21,11** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J05 – gleichmäßig auf 7 Personen

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %), Platz 1
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %), Platz 2
- l3: 3 × Artikel 3 à 3,33 € (Klasse 3 %)
- l4: 1 × Artikel 4 à 4,50 € (Klasse 17 %), Platz 1
- Teilung: gleichmäßig auf 7

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 4,07 | 3,95 | 0,12 |
| 1 | 17 % | 4,08 | 3,49 | 0,59 |
| 1 | **Summe** | **8,15** | | |
| 2 | 3 % | 4,07 | 3,95 | 0,12 |
| 2 | 17 % | 4,07 | 3,48 | 0,59 |
| 2 | **Summe** | **8,14** | | |
| 3 | 3 % | 4,07 | 3,95 | 0,12 |
| 3 | 17 % | 4,07 | 3,48 | 0,59 |
| 3 | **Summe** | **8,14** | | |
| 4 | 3 % | 4,07 | 3,95 | 0,12 |
| 4 | 17 % | 4,07 | 3,48 | 0,59 |
| 4 | **Summe** | **8,14** | | |
| 5 | 3 % | 4,07 | 3,95 | 0,12 |
| 5 | 17 % | 4,07 | 3,48 | 0,59 |
| 5 | **Summe** | **8,14** | | |
| 6 | 3 % | 4,07 | 3,95 | 0,12 |
| 6 | 17 % | 4,07 | 3,48 | 0,59 |
| 6 | **Summe** | **8,14** | | |
| 7 | 3 % | 4,07 | 3,95 | 0,12 |
| 7 | 17 % | 4,07 | 3,48 | 0,59 |
| 7 | **Summe** | **8,14** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J06 – frei gewählter Betrag 20,00 €, dann Rest

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 33,33 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 20,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 10,01 € (Klasse 14 %)
- Teilung: Betrag 20,00 € → Rest

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 10,52 | 10,21 | 0,31 |
| 1 | 14 % | 3,16 | 2,77 | 0,39 |
| 1 | 17 % | 6,32 | 5,40 | 0,92 |
| 1 | **Summe** | **20,00** | | |
| 2 | 3 % | 22,81 | 22,15 | 0,66 |
| 2 | 14 % | 6,85 | 6,01 | 0,84 |
| 2 | 17 % | 13,68 | 11,69 | 1,99 |
| 2 | **Summe** | **43,34** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J07 – Artikel, dann Rest gleichmäßig auf 2

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 33,33 € (Klasse 3 %)
- l2: 1 × Artikel 2 à 20,00 € (Klasse 17 %)
- l3: 1 × Artikel 3 à 10,01 € (Klasse 14 %)
- Teilung: Artikel l2 → gleichmäßig auf 2

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 17 % | 20,00 | 17,09 | 2,91 |
| 1 | **Summe** | **20,00** | | |
| 2 | 3 % | 16,67 | 16,18 | 0,49 |
| 2 | 14 % | 5,00 | 4,39 | 0,61 |
| 2 | **Summe** | **21,67** | | |
| 3 | 3 % | 16,66 | 16,17 | 0,49 |
| 3 | 14 % | 5,01 | 4,39 | 0,62 |
| 3 | **Summe** | **21,67** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J08 – Teilung mit Bestellrabatt

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Artikel 1 à 18,50 € (Klasse 3 %), Platz 1
- l2: 1 × Artikel 2 à 24,00 € (Klasse 17 %), Platz 2
- l3: 3 × Artikel 3 à 3,33 € (Klasse 3 %)
- l4: 1 × Artikel 4 à 4,50 € (Klasse 17 %), Platz 1
- Bestellrabatt: 10 %
- Teilung: Platz 1 → gleichmäßig auf 2

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 16,65 | 16,17 | 0,48 |
| 1 | 17 % | 4,05 | 3,46 | 0,59 |
| 1 | **Summe** | **20,70** | | |
| 2 | 3 % | 4,50 | 4,37 | 0,13 |
| 2 | 17 % | 10,80 | 9,23 | 1,57 |
| 2 | **Summe** | **15,30** | | |
| 3 | 3 % | 4,49 | 4,36 | 0,13 |
| 3 | 17 % | 10,80 | 9,23 | 1,57 |
| 3 | **Summe** | **15,29** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J09 – Menü mit Wein, halbiert

vor Ort, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 1 × Menü 1 à 45,00 € (Klasse 3 %); Bestandteile Vorspeise 12,00 € (Klasse 3 %), Hauptgang 28,00 € (Klasse 3 %), Wein 10,00 € (Klasse 17 %); Aufteilung anteilig nach Einzelpreisen
- Teilung: Artikel l1 (1/2) → Rest

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 3 % | 18,00 | 17,48 | 0,52 |
| 1 | 17 % | 4,50 | 3,85 | 0,65 |
| 1 | **Summe** | **22,50** | | |
| 2 | 3 % | 18,00 | 17,48 | 0,52 |
| 2 | 17 % | 4,50 | 3,85 | 0,65 |
| 2 | **Summe** | **22,50** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

### J10 – gleichmäßig auf 3, Take-away mit KVA

Take-away, Leistungsdatum 2026-12-21, Rundung je Beleg und Satz.

- l1: 2 × Artikel 1 à 12,50 € (Klasse vor Ort 3 % / Take-away 8 %)
- l2: 1 × Artikel 2 à 4,50 € (Klasse 17 %)
- Teilung: gleichmäßig auf 3

| Teilbeleg | Satz | Brutto | Netto | Steuer |
|---|---|---|---|---|
| 1 | 8 % | 8,34 | 7,72 | 0,62 |
| 1 | 17 % | 1,50 | 1,28 | 0,22 |
| 1 | **Summe** | **9,84** | | |
| 2 | 8 % | 8,33 | 7,71 | 0,62 |
| 2 | 17 % | 1,50 | 1,28 | 0,22 |
| 2 | **Summe** | **9,83** | | |
| 3 | 8 % | 8,33 | 7,71 | 0,62 |
| 3 | 17 % | 1,50 | 1,28 | 0,22 |
| 3 | **Summe** | **9,83** | | |

Prüfung Fiduciaire: ☐ richtig ☐ abweichend: ……

## Freigabe

| Rolle | Name | Datum | Ergebnis |
|---|---|---|---|
| Fiduciaire | | | |
| Betreiber | | | |
