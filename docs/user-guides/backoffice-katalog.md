# Backoffice: Katalog pflegen (Phase 2, Modul 2.2)

Gilt für Owner und Manager (Permissions `product.edit`, `price.edit`; Steuerklassen nur mit
`settings.edit`). Alle Beispielwerte in der Demo („Bistro Démo“) sind fiktiv.

## Reihenfolge beim Einrichten

1. **Steuern** – Steuerklassen mit Sätzen je Verkaufsart (Restaurant, Take-away, alle) und Gültigkeit.
   Die echten Sätze bestätigt der Fiduciaire. Ein falscher Satz wird **archiviert und neu angelegt**,
   nie geändert. Überschneidende Sätze derselben Verkaufsart lehnt das System ab; ein Satz für
   „Restaurant“ neben „alle“ hat Vorrang.
2. **Kategorien** – Kategorien (mit Oberkategorie), Gänge (Vorspeise, Hauptgang …) und
   Kennzeichnungen (vegan, vegetarisch, scharf …).
3. **Modifier** – Gruppen mit Mindest-/Höchstauswahl (Pflicht = Mindestauswahl ≥ 1), Optionen mit
   Aufpreis (auch negativ), Küchenbon-Text und Allergenen. Entfernte Optionen werden archiviert.
4. **Artikel** – Name in FR/DE/EN (fehlende Übersetzungen werden nach dem Speichern genannt),
   Küchenbon-Name, SKU (eindeutig, auch gegenüber Varianten), Barcode, Kategorie, Steuerklasse,
   Gang, Allergene (14 EU-Hauptallergene), Kennzeichnungen, Modifiergruppen, Varianten.
   „Ausverkauft“/„Verfügbar“ gilt je Standort.
5. **Preise** – Preislisten mit Verkaufsart, Zeitfenster (z. B. Happy Hour Mo–Fr 17:00–19:00) und
   Priorität (höher gewinnt). Bruttopreise in Euro, z. B. `12,50`. Ein leeres Feld bedeutet „kein Preis
   in dieser Liste“. Mit **Preisprüfung** lässt sich für einen Zeitpunkt kontrollieren, welcher Preis,
   welcher Steuersatz und welche Verfügbarkeit gelten.

## Änderungen nachvollziehen

Jede Seite hat einen **Änderungsverlauf** (wer, wann, vorher/nachher). Gleichzeitige Änderungen werden
erkannt: Wer mit einem veralteten Stand speichert, erhält eine Meldung und lädt neu.

## Bekannte Einschränkungen

Menü-Auswahl und POS-Tastenlayouts werden vorerst über die API gepflegt (K-14). Bereichspreise
(z. B. Terrasse) und Produktionsstationen folgen mit Modul 2.3 (K-15).
