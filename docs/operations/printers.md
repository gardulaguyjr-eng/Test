# Drucker einrichten und prüfen

Stand: Phase 2, Modul 2.6. Gedruckt wird später über den lokalen Dienst im Restaurant (Bridge, Modul 2.8);
dieses Dokument beschreibt die Einrichtung und die Prüfung mit echter Hardware.

## 1. Voraussetzungen

- ESC/POS-kompatibler Netzwerk-Thermodrucker (Epson TM-Serie oder kompatibel), Port 9100 (PRT-001).
- Feste IP-Adresse oder DHCP-Reservierung im Betriebsnetz (PRT-021).
- Papierbreite 80 mm (48 Zeichen) oder 58 mm (32 Zeichen) (PRT-017).

## 2. Im Backoffice anlegen

**Stationen und Drucker → Neuer Drucker**: Name, Adresse, Port, Codepage, Papierbreite, optional Ersatzdrucker.
Danach **Testseite** wählen: Die Vorschau zeigt die Seite genau so, wie sie mit dieser Codepage und Breite
gedruckt wird.

## 3. Codepage wählen (PRT-016)

| Codepage | `ESC t` (Epson) | € | Œ/œ, Ÿ | Empfehlung |
|---|---|---|---|---|
| CP858 | 19 | ja | Ersatz „OE/oe“, „Y“ | Standard, auf fast allen Epson-kompatiblen Geräten vorhanden |
| CP1252 | 16 | ja | ja | beste Abdeckung, wenn das Modell sie kennt |
| ISO-8859-15 | 40 | ja | ja (kein ½ ¼) | Alternative zu CP1252 |
| CP850 | 2 | Ersatz „EUR“ | Ersatz | nur für ältere Geräte |
| CP437 | 0 | Ersatz „EUR“ | Ersatz | nur für ältere Geräte |

Die Nummern für `ESC t` gelten für Epson. Andere Hersteller nutzen teils andere Nummern; dann erscheinen auf
der gedruckten Testseite falsche Zeichen. In diesem Fall eine andere Codepage wählen und die Testseite erneut
drucken. Zeichen, die eine Codepage nicht kennt, werden lesbar ersetzt (z. B. „’“ → „'“), sonst als „?“.

## 4. Testseite mit echter Hardware drucken (manuelle Abnahme)

Von einem Rechner im selben Netz:

```bash
pnpm --filter @boho/printing print:test-page -- --host 192.168.1.50 --code-page CP858 --width 80 --locale fr
```

Ausgabe: `{"kind":"PRINTED"}` bei Erfolg, sonst z. B. `{"kind":"NOT_PRINTED","reason":"paper_out"}`.
Mit `--preview` wird nichts gesendet, nur die Vorschau ausgegeben. Mit `--no-status` wird die Vorab-Statusabfrage
übersprungen (für Modelle ohne Rückkanal).

Prüfen: alle Sonderzeichen lesbar, Lineal genau eine Zeile, fett/invertiert/groß sichtbar, sauberer Schnitt.

## 5. Ablauf eines Druckauftrags (PRT-004, PRT-005, PRT-011, PRT-022)

1. Verbindung aufbauen (Zeitlimit 3 s). Schlägt das fehl: **sicher nicht gedruckt**.
2. Statusabfrage `DLE EOT 2`: Deckel offen, Papierende oder Fehler → **sicher nicht gedruckt**.
3. Bon senden, danach Abschluss-Probe `GS r 1`. Der Drucker beantwortet sie erst, wenn er alle Daten davor
   verarbeitet hat → **gedruckt**.
4. Bricht die Verbindung nach dem Senden ab oder kommt keine Antwort: **Ausgang unbekannt**. Der Bon wird erneut
   gedruckt und trägt oben „WIEDERHOLUNG – ggf. doppelt“.
5. Wiederholung nach 2 s, 5 s, …; nach 3 Fehlschlägen sofort auf den Ersatzdrucker der Station (mit Alarm);
   fällt auch dieser aus, endet der Auftrag als „fehlgeschlagen“ mit Alarm.

## 6. Bekannte Grenzen

Siehe `docs/KNOWN_ISSUES.md` (K-19, K-27 bis K-29).
