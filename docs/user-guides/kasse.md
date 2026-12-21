# Kasse (Tablet)

Gilt ab Phase 2, Modul 2.10. Alle Beispiele beziehen sich auf das fiktive Testrestaurant.
Bezahlen und Rechnungen folgen in Phase 3.

## Einrichten (einmal je Tablet)

1. Im Backoffice unter **Geräte** einen Kopplungscode für ein Kassengerät erzeugen (Recht `device.manage`).
2. Am Tablet die Adresse der Bridge öffnen (HTTPS, wird bei der Installation vorgegeben) und den Code
   eingeben. Das Tablet erzeugt dabei seinen eigenen Schlüssel; der Code gilt 10 Minuten und nur einmal.
3. Im Browsermenü „Zum Home-Bildschirm“ wählen, damit die Kasse wie eine App im Vollbild startet.

Wird ein Tablet im Backoffice gesperrt, zeigt es wieder die Einrichtung.

## Anmelden

Name antippen, PIN eingeben, **OK**. Nach Inaktivität (Standard 60 Sekunden) meldet die Kasse automatisch
ab. Die Sprache (Français, Deutsch, English) wählt man auf dem Anmeldebildschirm; sie bleibt am Tablet.

## Bestellung aufnehmen

1. Bereich wählen, Tisch antippen. Ein freier Tisch wird geöffnet, ein belegter zeigt seine Bestellung.
   **Comptoir/Theke** öffnet eine Bestellung ohne Tisch. Ein Tisch „à nettoyer/zu reinigen“ wird durch
   Antippen wieder frei.
2. Kategorie wählen, Artikel antippen. Hat der Artikel Varianten oder Optionen (z. B. Garstufe), öffnet sich
   ein Dialog; Pflichtauswahlen sind markiert, **Hinzufügen** geht erst, wenn alles stimmt. Menge und Gang
   lassen sich dort einstellen.
3. Noch nicht gesendete Positionen: **−/+** ändert die Menge, **Halten** hält sie zurück.
4. **An Küche senden** schickt alle nicht gehaltenen Positionen. Gehaltene Gänge ruft man mit
   **‹Gang› abrufen** ab.
5. Gästezahl mit **−/+** oben in der Bestellung.

Ausverkaufte oder zeitlich nicht verfügbare Artikel sind grau. Wer das Recht hat, schaltet mit
**Ausverkauft** in einen Modus, in dem ein Tipp auf einen Artikel „ausverkauft“ ein- oder ausschaltet; alle
Tablets sehen das sofort.

## Stornieren

Gesendete Positionen mit **Stornieren**, Menge und Grund (Pflicht) angeben. Braucht der Storno eine
Freigabe (z. B. fremde Bestellung oder nach Ablauf der Frist), wählt eine berechtigte Person ihren Namen und
gibt ihre PIN ein. Die PIN wird nicht gespeichert.

## Statusleiste

| Anzeige | Bedeutung |
|---|---|
| Bridge verbunden / nicht erreichbar | WLAN-Verbindung zum Restaurant-Server |
| Cloud verbunden / offline seit … | Internet der Bridge; der Betrieb läuft auch offline weiter |
| Alles gesendet / n noch nicht gesendet / n abgelehnt | Warteschlange des Tablets; antippen zeigt Details |
| Uhr weicht n Min. ab | Uhr des Tablets prüfen lassen |

Ist die Bridge kurz nicht erreichbar, nimmt die Kasse weiter auf: Die Positionen erscheinen sofort und
werden automatisch gesendet, sobald die Verbindung zurück ist – auch nach einem Neustart des Tablets.
Abgelehnte Befehle (z. B. Preis inzwischen geändert) bleiben in der Liste, bis man sie mit **Gesehen**
bestätigt; bei fehlender Freigabe kann man sie dort freigeben lassen.
