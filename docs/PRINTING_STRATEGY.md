# BOHO OS – Druckstrategie

Stand: 2026-12-19 · Status: **Entwurf** · Druckermodelle noch unbekannt (Q-HW-02)

## 1. Grundsatz

Alle Drucke laufen über den **Druck-Spooler der Bridge** im Restaurant-LAN. Die
Bridge rendert ESC/POS, verwaltet eine persistente Warteschlange, wiederholt
fehlgeschlagene Aufträge und weicht auf Ersatzdrucker aus. Tablets drucken nie direkt –
außer im Notfallablauf bei Bridge-Ausfall (OFF-015).

```mermaid
flowchart LR
  E["Ereignis\n(Bon senden, Rechnung, Zwischenrechnung, Z-Bericht)"] --> R["Routing\nArtikel → Station → Drucker"]
  R --> J["PrintJob in Warteschlange\n(persistiert, idempotent)"]
  J --> S{"senden TCP 9100"}
  S -- ok --> D["PRINTED"]
  S -- Fehler --> W["RETRYING (Backoff)"]
  W -- "N Fehlschläge" --> F["Ersatzdrucker\n+ Alarm POS/KDS/Backoffice"]
  F --> S
```

## 2. Anforderungen (PRT)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| PRT-001 | MUST | ESC/POS über TCP (Port 9100) für Netzwerkdrucker. | 2 |
| PRT-002 | COULD | USB-Drucker direkt an der Bridge. | 2 |
| PRT-003 | OUT_OF_SCOPE | Bluetooth-Drucker. | – |
| PRT-004 | MUST | Persistente Warteschlange mit Status `QUEUED`, `SENDING`, `PRINTED`, `RETRYING`, `FAILED`, `CANCELLED`; übersteht Neustart der Bridge. | 2 |
| PRT-005 | MUST | Wiederholung mit steigendem Abstand; nach konfigurierbarer Anzahl Fehlschläge Umleitung auf den Ersatzdrucker der Station und Alarm. | 2 |
| PRT-006 | MUST | Routing: Artikel → Produktionsstation → Drucker; optional Ausnahme je Bereich (z. B. Terrassenbar). Modifier mit eigenem Artikel folgen dem Routing ihres Hauptartikels, sofern nicht anders konfiguriert. | 2 |
| PRT-007 | MUST | Je Station Einzelbon (ein Bon je Position) oder Sammelbon (ein Bon je Senden). | 2 |
| PRT-008 | MUST | Bon-Inhalt: Station, Tisch(e), Gästezahl, Mitarbeiter, Uhrzeit, Bestell-/Bonnummer, Gang, Positionen mit Menge, Modifiern und Hinweisen, Sitzplatz (falls genutzt). | 2 |
| PRT-009 | MUST | Allergien: eigener, invertiert gedruckter Block oben auf dem Bon und zusätzlich an der betroffenen Position. | 2 |
| PRT-010 | MUST | Kennzeichnung NACHSENDUNG, STORNO, NACHDRUCK, NOTFALL in großer Schrift am Bonanfang. | 2 |
| PRT-011 | MUST | Unbekannter Ausgang (Verbindung bricht während des Sendens ab): Auftrag wird erneut gedruckt mit Kennzeichnung „WIEDERHOLUNG – ggf. doppelt“. Lieber ein gekennzeichnetes Duplikat als ein verlorener Bon. | 2 |
| PRT-012 | MUST | Testseite je Drucker aus dem Backoffice und vom POS. | 2 |
| PRT-013 | MUST | Kassenbelege: Rechnung, Zwischenrechnung (gekennzeichnet), Duplikat (gekennzeichnet mit Nummer), Gutschrift, Z-/X-Bericht, Kassensitzungsbericht, Gutschein. | 3 |
| PRT-014 | MUST | Kassenschublade über Drucker-Impuls öffnen: automatisch bei Barzahlung, manuell nur mit `cash.drawer.open` (Audit). | 3 |
| PRT-015 | MUST | Belegvorlagen konfigurierbar (Logo, Kopf, Fuß, Pflichtangaben nach Q-LEG-02); Texte übersetzt. | 3 |
| PRT-016 | MUST | Zeichensatz mit französischen, deutschen und luxemburgischen Sonderzeichen sowie €; Codepage je Druckermodell konfigurierbar; Testseite enthält alle Sonderzeichen. | 2 |
| PRT-017 | MUST | Papierbreite 80 mm; 58 mm als COULD. | 2 |
| PRT-018 | MUST | Druckstatus sichtbar: am POS beim Senden, im Backoffice je Drucker (letzter Erfolg, Fehler, Warteschlangenlänge). | 2 |
| PRT-019 | MUST | Je Station Ausgabe Drucker, KDS oder beides (KDS-014). | 2/5 |
| PRT-020 | SHOULD | Druckprotokoll 90 Tage abrufbar. | 2 |
| PRT-021 | MUST | Drucker werden manuell per IP konfiguriert (feste Adresse/DHCP-Reservierung); automatische Suche COULD. | 2 |
| PRT-022 | SHOULD | Statusabfrage des Druckers (Papier leer, Deckel offen), wo das Modell es unterstützt. | 2 |
| PRT-023 | SHOULD | QR-Code-Druck (Gutschein, ggf. Rechnung). | 3 |
| PRT-024 | MUST | Rendering von Bons ist deterministisch und wird mit Snapshot-Tests geprüft (TST-030). | 2 |
| PRT-025 | MUST | Druck-Simulator (virtueller ESC/POS-Drucker) für automatisierte Tests: Erfolg, Timeout, Verbindungsabbruch, Papier leer. | 2 |

## 3. Bon-Layout (Beispiel, Sammelbon Küche)

```
================================
  KÜCHE            NACHSENDUNG
================================
 ██ ALLERGIE: Erdnuss (Platz 2) ██
--------------------------------
Tisch 12   Gäste 4   Bon K-0457
Kellner: Marie      19:42
Gang: HAUPTGANG
--------------------------------
2x Entrecôte
   - medium
   - Beilage: Pommes → Salat
1x Risotto       (Platz 2)
   ! ALLERGIE Erdnuss
   Hinweis: ohne Parmesan
================================
```

Texte wie „KÜCHE“, „NACHSENDUNG“, „Gang“ kommen aus den Übersetzungsdateien; die
Bonsprache ist je Station einstellbar (geplant mit Modul 2.7, K-28).

Umgesetzt in `packages/printing` (Modul 2.6); die geprüften Beispiele stehen als Snapshot-Dateien in
`packages/printing/src/layouts/__snapshots__/`. Ablauf eines Auftrags und Codepages: `docs/operations/printers.md`.

## 4. Hardware-Annahmen (zu bestätigen)

- ESC/POS-kompatible Netzwerk-Thermodrucker (z. B. Epson TM-Serie oder kompatibel).
- Kassenschublade am Kassendrucker.
- Feste IP-Adressen im Betriebs-VLAN.
Konkrete Modelle werden nach Q-HW-02 getestet und in `docs/operations/printers.md`
dokumentiert (Einrichtung und Testverfahren dort bereits beschrieben).
