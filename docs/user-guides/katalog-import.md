# Katalog importieren und exportieren (Backoffice)

Seite: **Katalog → Import / Export**. Berechtigung: `product.edit` für den Import; für Preisspalten
zusätzlich `price.edit`. Exportieren dürfen Benutzer mit `product.edit` oder `price.edit`.

## Ablauf

1. **Exportieren** (CSV oder XLSX). Die Datei enthält alle einfachen und offenen Artikel mit ihren Preisen.
2. Datei in einer Tabellenkalkulation bearbeiten und speichern (CSV als UTF-8, Trennzeichen `;`, oder XLSX).
3. **Datei wählen**. Es wird eine **Vorschau** erstellt; am Katalog ändert sich noch nichts.
4. Vorschau prüfen: Anzahl neuer, geänderter, unveränderter und fehlerhafter Zeilen, Kontrollsumme je
   Preisliste, neue Kategorien und die Änderungen je Zeile („alt → neu“).
5. **Import übernehmen** (nur ohne Fehler möglich) oder **Verwerfen**.

Die Übernahme erfolgt vollständig oder gar nicht. Wurde der Katalog seit der Vorschau geändert, wird die
Übernahme abgelehnt; laden Sie die Datei dann erneut hoch. Jede Änderung erscheint im Audit-Log mit der
Kennung des Imports als Grund.

## Spalten

| Spalte | Inhalt |
|---|---|
| `sku` | Pflicht. Schlüssel des Artikels; vorhandene SKU = Änderung, neue SKU = neuer Artikel |
| `type` | `SIMPLE` oder `OPEN_ITEM` (nur bei neuen Artikeln; Menüs werden nicht importiert) |
| `category` | Kategoriepfad, z. B. `Desserts > Tartes`; fehlende Kategorien werden angelegt |
| `name_fr`, `name_de`, `name_en` | Name je Sprache |
| `kitchen_name` | Name auf dem Küchenbon |
| `tax_class` | Schlüssel der Steuerklasse, z. B. `food` (wie im Export) |
| `course` | Gang, französischer Name wie im Export (z. B. `Entrée`) |
| `station` | Schlüssel der Produktionsstation, z. B. `kitchen` |
| `allergens`, `labels` | durch Komma getrennte Schlüssel, z. B. `gluten,milk` |
| `cost_price` | Einkaufspreis, z. B. `3,20` |
| `barcode` | optional |
| `active` | `1` oder `0` |
| `price:<Preisliste>` | Verkaufspreis in dieser Preisliste, z. B. Spalte `price:Standard` mit `12,50` |

## Regeln

- **Leere Zelle = keine Änderung.** Bei neuen Artikeln gelten die Standardwerte.
- **`-` leert ein Feld** (z. B. Barcode, Gang) oder entfernt den Preis aus einer Preisliste.
- Derselbe Import zweimal ändert beim zweiten Mal nichts.
- Ein Import archiviert keine Artikel; Artikel, die in der Datei fehlen, bleiben unverändert.
- Beträge mit Komma oder Punkt und höchstens zwei Nachkommastellen; keine Tausendertrennzeichen.
- Höchstens 5000 Zeilen und 5 MiB je Datei.

## Artikelbilder

Im Artikelformular unter **Bild** eine PNG-, JPEG- oder WebP-Datei (max. 2 MiB) wählen und speichern.
Jede Datei wird vor der Annahme auf Viren geprüft; andere Formate (z. B. SVG) werden abgelehnt.
