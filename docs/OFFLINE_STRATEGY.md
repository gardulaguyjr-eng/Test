# BOHO OS – Offline-Strategie und Synchronisation

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe**

## 1. Betriebsmodi

| Modus | Lage | Was funktioniert |
|---|---|---|
| **M0 – Normal** | Internet + Bridge + Geräte verfügbar | alles |
| **M1 – Internet aus** | Bridge und Geräte im LAN verbunden, keine Cloud | gesamter Restaurantbetrieb laut OFF-011; Karte, Online-Reservierung und E-Mail eingeschränkt (OFF-012) |
| **M2 – Bridge aus** | Hardwareausfall der Bridge | Ersatz-Bridge innerhalb des RTO (OFF-016); bis dahin Notfallablauf (OFF-015) |
| **M3 – Gerät ohne LAN** | einzelnes Tablet außerhalb WLAN-Reichweite | Bestellungen werden in der Outbox gehalten und beim Wiederverbinden gesendet; kein Bon, keine Rechnung, deutlich angezeigt |

```mermaid
stateDiagram-v2
  [*] --> M0
  M0 --> M1: Internet weg
  M1 --> M0: Internet zurück → Sync
  M0 --> M2: Bridge-Ausfall
  M1 --> M2: Bridge-Ausfall
  M2 --> M1: Ersatz-Bridge ohne Internet
  M2 --> M0: Ersatz-Bridge mit Internet
```

## 2. Anforderungen (OFF)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| OFF-001 | MUST | Im Modus M1 funktionieren alle Funktionen aus OFF-011 ohne Einschränkung und ohne Datenverlust. | 2/3 |
| OFF-002 | MUST | Die Bridge ist pro Standort die maßgebliche Instanz für den laufenden Betrieb; Tablets sind Thin Clients mit Outbox und Lese-Cache (ARC-010). | 2 |
| OFF-003 | MUST | Jede schreibende Aktion ist ein **Befehl** mit Ereignis-ID (UUIDv7), auf dem Gerät erzeugt, bevor sie gesendet wird. Dieselbe ID darf beliebig oft gesendet werden und wirkt genau einmal. | 2 |
| OFF-004 | MUST | Das Gerät behält einen Befehl in seiner Outbox, bis die **Cloud** ihn bestätigt hat (nicht nur die Bridge). So kann eine Ersatz-Bridge aus den Geräten wiederhergestellt werden. | 2 |
| OFF-005 | MUST | Die Bridge schreibt jedes angenommene Ereignis in ein append-only Journal und vergibt eine fortlaufende **Standort-Sequenz** (`locationSeq`). | 2 |
| OFF-006 | MUST | Bridge → Cloud: Ereignisse werden in `locationSeq`-Reihenfolge übertragen (mindestens einmal); die Cloud wendet jede Ereignis-ID höchstens einmal an und quittiert. | 2 |
| OFF-007 | MUST | Cloud → Bridge: Stammdaten (Artikel, Preise, Steuern, Tischplan, Benutzer, Rechte, Druckerkonfiguration) und Reservierungen werden über einen Versions-Cursor inkrementell übertragen. Die Bridge arbeitet bei Ausfall mit dem letzten Stand weiter und zeigt dessen Alter. | 2 |
| OFF-008 | MUST | Konflikte werden nach der Regeltabelle §5 entschieden; nichts wird stillschweigend überschrieben. | 2 |
| OFF-009 | MUST | Konflikte ohne automatische Regel erscheinen in einer Konfliktliste im Backoffice mit beiden Ständen und werden manuell aufgelöst (auditiert). | 2/7 |
| OFF-010 | MUST | Jedes Gerät zeigt dauerhaft: Cloud verbunden/getrennt (seit wann), Bridge verbunden/getrennt, Anzahl unbestätigter Befehle, Alter der Reservierungsliste. | 2 |
| OFF-011 | MUST | Offline (M1) verfügbar: Anmeldung eines gekoppelten Geräts per PIN, Tisch öffnen, Bestellung aufnehmen/ändern, Küchenbon senden, Storno mit Berechtigung bzw. Manager-Freigabe, Zwischenrechnung, Barzahlung, Rechnung drucken (mit Standort-Nummernkreis), Tisch schließen, Tische verschieben/zusammenlegen, Kassensitzung öffnen/schließen, Ein-/Auszahlungen, Tagesabschluss mit Z-Bericht, Gutschein-**Verkauf** im Restaurant, Ankunftsstatus heutiger Reservierungen, Walk-ins, „ausverkauft“-Schalter. | 2/3 |
| OFF-012 | MUST | Offline **nicht** verfügbar (klar angezeigt): Kartenzahlung (außer der Zahlungsanbieter unterstützt Offline-Autorisierung und DEC-008 erlaubt sie), Gutschein-**Einlösung** (außer DEC-016), Annahme neuer Online-Reservierungen in der Bridge-Ansicht, E-Mail-/SMS-Versand (wird in der Cloud nachgeholt), Stammdatenpflege, Berichte außerhalb des laufenden Tages. | 2/3 |
| OFF-013 | MUST | Die Bridge hält eine Kopie der Reservierungen von heute und morgen; online wird sie mindestens jede Minute aktualisiert (zusätzlich Push bei Änderungen). | 4 |
| OFF-014 | MUST | Offline geänderter Ankunfts-/Sitzstatus wird nachsynchronisiert. Während des Ausfalls online eingegangene Neubuchungen, Änderungen und Stornos werden nach Wiederverbindung auf allen Geräten hervorgehoben. | 4 |
| OFF-015 | SHOULD | Notfallablauf bei Bridge-Ausfall (M2) bis zur Ersatz-Bridge: Bestellungen werden am Tablet weiter erfasst und bleiben in der Outbox; Küchenbons druckt das Tablet direkt auf den Stationsdrucker (gekennzeichnet „NOTFALL“); **keine** Rechnungsnummern; Barzahlungen werden als „offene Notfallzahlung“ mit Papierquittung erfasst und nach Wiederherstellung belegt. Die rechtliche Zulässigkeit klärt Q-LEG-05. | 7 |
| OFF-016 | MUST | Ersatz-Bridge (Cold Standby): Ein vorbereiteter zweiter Mini-PC kann innerhalb von 30 Minuten durch eine angeleitete Person in Betrieb genommen werden; Zustand aus Cloud-Stand + Wiedereinspielen der Geräte-Outboxen. | 7 |
| OFF-017 | MUST | Bridge an USV mit geordnetem Herunterfahren; SQLite im WAL-Modus, jede Transaktion dauerhaft geschrieben, bevor das Gerät eine Bestätigung erhält. | 2 |
| OFF-018 | MUST | Die Bridge kann mindestens 72 Stunden ohne Internet arbeiten (Speicherplatz, Rechte-Schnappschuss nach AUTH-014). | 7 |
| OFF-019 | MUST | Uhrzeit: Die Bridge synchronisiert per NTP, solange online; fachliche Zeitstempel (Beleg, Kassenbuchung) setzt die Bridge, nicht das Tablet. Abweichung Gerät ↔ Bridge > 2 Minuten wird angezeigt. | 2 |
| OFF-020 | MUST | Stammdatenänderungen während eines Ausfalls wirken erst nach dem Sync; bereits erfasste Positionen behalten ihren Snapshot (DB-013). | 2 |
| OFF-021 | MUST | Sync-Protokoll versioniert (ARC-021); jedes Ereignis trägt `schemaVersion`; unbekannte Versionen werden abgelehnt und gemeldet, nicht verworfen. | 2 |
| OFF-022 | MUST | Automatisierte Offline-, Chaos- und Synchronisationstests nach TST-010 bis TST-012. | 2/7 |
| OFF-023 | MUST | Die Bridge ist im LAN unter fester Adresse erreichbar (DHCP-Reservierung) und liefert POS-API und KDS-App ohne Internet aus. | 2 |
| OFF-024 | MUST | Bridge-Updates nur außerhalb der Servicezeiten, gestaffelt, mit automatischer Rückkehr zur vorherigen Version bei fehlgeschlagener Selbstprüfung (OPS-007). | 2 |
| OFF-025 | COULD | Hot Standby (zweite Bridge mit laufender Replikation). | – |
| OFF-026 | MUST | Offline gelten dieselben Permissions und Constraints wie online (Rechte-Schnappschuss). | 2 |
| OFF-027 | MUST | Ein Tagesabschluss wird erst als „in Cloud bestätigt“ markiert, wenn alle Ereignisse bis zu seiner `locationSeq` quittiert sind; bis dahin warnt das Backoffice. | 3 |

## 3. Was wo gespeichert wird

| Daten | Tablet | Bridge | Cloud |
|---|---|---|---|
| Unbestätigte Befehle | Outbox (bis Cloud-Quittung) | Journal | Journal |
| Stammdaten | Lese-Cache | vollständig für Standort | führend |
| Offene Bestellungen, Tischstatus | Lese-Cache | führend | Kopie |
| Rechnungen der Standort-Kreise | – | erstellt, Nummer vergeben | Archiv (führend langfristig) |
| Online-Belege (Gutschein-Shop, Anzahlung) | – | – | erstellt, führend |
| Reservierungen | Lese-Cache | Kopie heute/morgen | führend |
| Gutschein-/Anzahlungs-Ledger | – | – (außer DEC-016) | führend |
| Kassensitzungen, Z-Bericht | – | führend am Tag | Archiv |

## 4. Ablauf eines Befehls

```mermaid
sequenceDiagram
  autonumber
  participant T as Tablet
  participant B as Bridge
  participant C as Cloud
  T->>T: Befehl + eventId in Outbox
  T->>B: senden (LAN, TLS)
  B->>B: prüfen (Rechte, Version, Domänenregeln)
  alt gültig
    B->>B: Journal schreiben, locationSeq vergeben, Zustand ändern
    B-->>T: angenommen (locationSeq, neue Version)
    B-->>T: Broadcast an alle Geräte
  else Konflikt / ungültig
    B-->>T: abgelehnt mit Grund (Befehl bleibt sichtbar, Nutzer entscheidet)
  end
  B->>C: Batch ab letzter Quittung
  C->>C: je eventId: schon bekannt? → überspringen, sonst anwenden
  C-->>B: Quittung bis locationSeq N
  B-->>T: Cloud-Quittung bis eventId X
  T->>T: Outbox bereinigen
```

## 5. Konfliktregeln

> Umsetzung der Konfliktregeln und des Befehlsprotokolls: `docs/architecture/orders-and-sync.md` (Modul 2.7).

| Ressource | Konfliktfall | Regel |
|---|---|---|
| Bestellposition hinzufügen | zwei Geräte gleichzeitig | beide werden angenommen (additiv, kein Konflikt) |
| Position ändern/stornieren | Position wurde inzwischen gesendet/storniert/bezahlt | Befehl wird abgelehnt; Gerät zeigt aktuellen Stand |
| Tisch verschieben/zusammenlegen | Zieltisch inzwischen belegt | abgelehnt, Nutzer wählt neu |
| Zahlung | Bestellung inzwischen verschoben | Zahlung bleibt an der Bestellung (nicht am Tisch); kein Konflikt |
| Zahlung | Betrag übersteigt inzwischen offenen Rest | abgelehnt; Rest wird neu angezeigt |
| Rechnung | – | kein Konflikt möglich (append-only, Nummer nur von der Bridge) |
| Reservierungsstatus (angekommen/gesetzt) | offline am Ort vs. online geändert | Status vom Ort gewinnt; Online-Änderung wird markiert |
| Reservierung storniert online, Gast offline gesetzt | – | Reservierung bleibt „gesetzt“, Storno-Ereignis wird in Konfliktliste gestellt |
| Reservierungsdaten (Zeit, Personen) | gleichzeitige Änderung online und intern | optimistische Sperre: zweite Änderung abgelehnt, Nutzer sieht neuen Stand |
| Artikel „ausverkauft“ | offline gesetzt, online geändert | letzter Zeitstempel der Bridge gewinnt |
| Stammdaten | nur in der Cloud änderbar | kein Konflikt |

## 6. Fehlerbilder und Reaktion

| Fehlerbild | Reaktion |
|---|---|
| Tablet sendet, Antwort geht verloren | Tablet sendet denselben Befehl erneut; Bridge erkennt eventId und antwortet mit dem ursprünglichen Ergebnis |
| Bridge sendet Batch, Quittung geht verloren | Bridge sendet erneut; Cloud überspringt bekannte eventIds |
| Cloud lehnt ein Ereignis fachlich ab (z. B. Version) | Ereignis wird als Konflikt markiert (OFF-009), Sync der folgenden Ereignisse läuft weiter, sofern sie nicht davon abhängen |
| Bridge-Speicher fast voll | Warnung ab 80 %, Alarm ab 90 % (MON-*) |
| Gerät war tagelang aus | Gerät lädt Cache neu; alte unbestätigte Befehle werden mit Hinweis gesendet und ggf. als Konflikt behandelt |
