# tools/demo

Interaktive Vorschau von BOHO OS im Browser. **Kein Teil des Produkts.**

- Nutzt die echte Rechen- und Belegelogik aus `@boho/domain` und `@boho/printing`.
- Läuft vollständig im Browser, ohne Server, ohne Datenbank, ohne Netzwerk.
- Nur fiktive Daten (Restaurant Démo SARL, LU00000000, Beispielartikel und -steuersätze).
- Der Tab „Fortschritt“ zeigt den Stand der Phasen und Module; er wird nach jedem Modul aktualisiert.

Bauen: `sh tools/demo/build.sh` → `tools/demo/dist/index.html` und `boho-demo.js`.
