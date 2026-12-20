# Backoffice: Tischplan, Stationen und Drucker

Gilt ab Phase 2, Modul 2.3. Alle Beispiele beziehen sich auf das fiktive Testrestaurant „Bistro Démo“.

## Tischplan (Recht `table.layout.edit`: Owner, Manager)

1. **Bereiche** anlegen: Name in FR/DE/EN, Typ (Innen, Veranda, Terrasse, Garten, Sonstiges), Kapazität,
   „wetterabhängig“ und Plangröße. Die Liste zeigt die Summe der Höchstplätze der Tische neben der Kapazität.
   Ein Bereich mit aktiven Tischen kann nicht archiviert werden.
2. **Tische** im gewählten Bereich anlegen: Name (je Standort eindeutig), Mindest- und Höchstplätze, Form,
   Größe, Drehung, Priorität, barrierefrei, Kinderwagen, online buchbar, aktiv.
3. **Grafischer Editor:** Tische mit Maus oder Finger ziehen (Raster 10). Mit der Tastatur: Tab wählt einen
   Tisch, Pfeiltasten verschieben (mit Umschalt in 1er-Schritten), R dreht um 15°. „Plan speichern“
   speichert alle Verschiebungen auf einmal. Hat inzwischen jemand anderes den Plan geändert, wird nichts
   gespeichert und eine Meldung erscheint – Seite neu laden und erneut verschieben.
4. **Kombinationen**: mindestens zwei aktive Tische desselben Standorts, eigene Platzspanne,
   „online buchbar“. Ein Tisch in einer aktiven Kombination kann nicht archiviert werden.

## Stationen und Drucker (Recht `settings.edit`: Owner)

1. **Drucker**: Name, feste IP-Adresse oder Hostname (keine URL), Port (Standard 9100), Zeichensatz
   (Standard CP858 mit €), Papierbreite 80 oder 58 mm, optional Ersatzdrucker desselben Standorts.
   Ein Drucker, der in einer Route oder als Ersatz verwendet wird, kann nicht archiviert werden.
2. **Produktionsstationen**: technischer Schlüssel, Name, Typ, Ausgabe (Drucker, Küchenmonitor, beides),
   Einzel- oder Sammelbon.
3. **Routen** je Station: eine Standardroute „Alle Bereiche“ je Standort und bei Bedarf eine Ausnahme je
   Bereich (Beispiel: Getränke von der Terrasse auf den Terrassenbar-Drucker).
4. Im **Artikelformular** wird die Produktionsstation des Artikels gewählt.

Gedruckt wird erst mit dem Druckdienst (Modul 2.6/2.8, siehe `docs/KNOWN_ISSUES.md` K-19).
