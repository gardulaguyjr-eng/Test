# BOHO OS – Reservierungsregeln

Stand: 2026-12-19 · Status: **Entwurf** · Konkrete Werte (Zeiten, Dauer, Grenzen) liefert
der Betreiber (Q-OPS-01, Q-FUN-04). Alle Werte sind konfigurierbar, keiner ist fest codiert.

## 1. Begriffe

| Begriff | Bedeutung |
|---|---|
| Service | Zeitraum mit eigenen Regeln, z. B. Mittag, Abend |
| Slot | buchbarer Ankunftszeitpunkt im Raster (z. B. alle 15 min) |
| Aufenthaltsdauer | geplante Belegungszeit je Gruppengröße |
| Kapazität | Summe der Plätze bzw. Tischkapazität im betrachteten Bereich |
| Taktung (Pacing) | Höchstzahl neuer Gäste bzw. Reservierungen pro Zeitfenster |
| Halt | vorläufige Reservierung während der Online-Zahlung, läuft ab |

## 2. Services und Verfügbarkeit (RES-001 bis RES-019)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RES-001 | MUST | Öffnungszeiten je Wochentag; Services mit Beginn, Ende und letzter Ankunftszeit. | 4 |
| RES-002 | MUST | Schließtage und Schließzeiträume (ganzer Standort, Bereich, Tisch). | 4 |
| RES-003 | MUST | Slot-Raster je Service konfigurierbar. | 4 |
| RES-004 | MUST | Aufenthaltsdauer nach Gruppengröße, optional je Service/Wochentag überschreibbar. | 4 |
| RES-005 | MUST | Kapazitätsgrenzen je Service (Gäste gesamt) und Taktung je Zeitfenster (max. neue Gäste und/oder Reservierungen). | 4 |
| RES-006 | MUST | Maximale Gruppengröße online; größere Gruppen werden zur Gruppenanfrage (EVT-001) geleitet. | 4 |
| RES-007 | MUST | Mindestvorlauf (z. B. 2 h) und Buchungshorizont (z. B. 90 Tage). | 4 |
| RES-008 | MUST | Spätester Zeitpunkt für Buchung, Änderung und Stornierung durch den Gast (je Service). | 4 |
| RES-009 | SHOULD | Überbuchungsregel je Service (Anzahl Gäste oder Prozent), nur intern nutzbar oder auch online (konfigurierbar). | 4 |
| RES-010 | MUST | Manuelle Sperrzeiten/Blockierungen für Standort, Bereich oder Tisch mit Grund. | 4 |
| RES-011 | MUST | Bestätigte Events blockieren die betroffenen Räume/Tische und Kapazität (EVT-014). | 5 |
| RES-012 | MUST | Wetterabhängige Bereiche: geschlossene Bereiche sind nicht buchbar; beim Schließen erscheint die Liste betroffener Reservierungen zur Umplatzierung (TBL-008). | 4 |
| RES-013 | MUST | Verfügbarkeit berücksichtigt Einzeltische und **definierte** Tischkombinationen (TBL-004). | 4 |
| RES-014 | SHOULD | Online-Kontingent: nur als „online buchbar“ markierte Tische/Kombinationen, damit Walk-in-Plätze frei bleiben. | 4 |
| RES-015 | MUST | Warteliste: Eintrag mit Wunschzeitraum; bei frei werdender Kapazität Angebot an den Gast mit Ablaufzeit; Annahme über Link. | 4 |
| RES-016 | MUST | **Tischbasierte Verfügbarkeit:** Ein Slot ist nur buchbar, wenn mindestens eine konkrete Zuordnung zu einem Tisch oder einer Kombination für die gesamte Aufenthaltsdauer existiert **und** die Kapazitäts- und Taktungsgrenzen eingehalten sind. | 4 |
| RES-017 | SHOULD | Pufferzeit zwischen zwei Reservierungen am selben Tisch (z. B. 15 min). | 4 |
| RES-018 | MUST | Verfügbarkeitsberechnung ist deterministisch (gleicher Datenstand → gleiches Ergebnis) und liegt in `packages/domain`. | 4 |
| RES-019 | MUST | Parallele Buchungen auf denselben letzten Platz: höchstens eine gelingt (Sperre auf Ressourcenebene in der Datenbank). | 4 |

### 2.1 Verfügbarkeitsalgorithmus (Kurzfassung)

1. Gültigen Service für Datum/Uhrzeit ermitteln (RES-001/002); sonst „geschlossen“.
2. Vorlauf, Horizont, maximale Gruppengröße prüfen (RES-006/007).
3. Aufenthaltsdauer bestimmen (RES-004) → Zeitfenster `[Ankunft, Ankunft + Dauer + Puffer)`.
4. Kandidaten: alle aktiven, (online) buchbaren Tische und Kombinationen in offenen,
   nicht gesperrten Bereichen mit `seatsMin ≤ Personen ≤ seatsMax`.
5. Kandidaten entfernen, die im Zeitfenster durch Reservierungen, Events, Sperren oder
   laufende Belegungen (heute) belegt sind.
6. Kapazitäts- und Taktungsgrenzen des Service prüfen (RES-005), Überbuchung berücksichtigen (RES-009).
7. Slot ist verfügbar, wenn nach 4–6 mindestens ein Kandidat übrig ist.

## 3. Reservierungswidget (RES-020 bis RES-039)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RES-020 | MUST | Mobil optimiert; Sprachen FR, DE, EN, LB (I18N-002); Sprache aus Browser vorgeschlagen, wählbar. | 4 |
| RES-021 | MUST | Standortauswahl, wenn der Mandant mehrere Standorte hat; bei einem Standort ausgeblendet. | 4 |
| RES-022 | MUST | Auswahl Datum, Personen, Uhrzeit (nur verfügbare Slots), Bereichswunsch (als Wunsch, nicht garantiert, sofern nicht anders konfiguriert). | 4 |
| RES-023 | MUST | Kontaktdaten: Vorname, Nachname, Telefon und/oder E-Mail (Pflichtfelder konfigurierbar, PRV-012). | 4 |
| RES-024 | MUST | Allergien (mit eigener ausdrücklicher Einwilligung, PRV-010) und Kommentar. | 4 |
| RES-025 | MUST | Besondere Bedürfnisse: Rollstuhl, Kinderwagen, Kinderstuhl (fließen in die Tischzuweisung). | 4 |
| RES-026 | MUST | Marketing-Einwilligung optional, nicht vorausgewählt; Bestätigung der Datenschutzhinweise. | 4 |
| RES-027 | SHOULD | Experience-Auswahl (z. B. Brunch, Menüabend) mit eigener Verfügbarkeit und ggf. Preis/Anzahlung. | 4 |
| RES-028 | MUST | Anzahlung/Garantie, wenn eine Regel greift (DEP-001, PAY-017/018). | 4 |
| RES-029 | MUST | Bestätigungsseite und Bestätigungsnachricht mit Änderungs- und Stornolink. | 4 |
| RES-030 | MUST | Self-Service: Datum/Uhrzeit/Personen ändern und stornieren innerhalb der Fristen (RES-008); jede Änderung erneut gegen die Verfügbarkeit geprüft. | 4 |
| RES-031 | MUST | Kalenderdatei (ICS) zum Herunterladen und als Anhang. | 4 |
| RES-032 | MUST | Schutz gegen Spam/Bots: Captcha, Rate Limit, Honeypot-Feld (SEC-016). | 4 |
| RES-033 | MUST | Barrierearm nach NFR-008; WCAG 2.1 AA angestrebt (NFR-009). | 4 |
| RES-034 | MUST | Einbettbar in die Restaurant-Webseite (Skript/iframe) und unter eigener URL aufrufbar. | 4 |
| RES-035 | MUST | Halt während der Online-Zahlung (Standard 10 min); läuft er ab, wird der Platz freigegeben. | 4 |
| RES-036 | MUST | Telefonnummern werden international normalisiert und geprüft. | 4 |
| RES-037 | SHOULD | Hinweis bei möglicher Doppelbuchung (gleicher Gast, gleicher Tag). | 4 |
| RES-038 | MUST | Gruppenanfrage-Formular (EVT-001) erreichbar aus dem Widget. | 5 |
| RES-039 | COULD | Gast bestätigt die Reservierung aktiv über die Erinnerung („Ich komme“). | 4 |

## 4. Reservierungsverwaltung (RES-040 bis RES-059)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RES-040 | MUST | Ansichten: Kalender (Monat/Woche), Tag, Service (Zeitleiste je Tisch), Tischplan, Liste. | 4 |
| RES-041 | MUST | Drag-and-drop: Reservierung auf andere Zeit oder anderen Tisch verschieben, mit sofortiger Regelprüfung. | 4 |
| RES-042 | MUST | Automatische Tischzuweisung als Vorschlag, jederzeit manuell änderbar (§5). | 4 |
| RES-043 | MUST | Mehrere Tische je Reservierung. | 4 |
| RES-044 | MUST | Personen und Zeit ändern; erneute Prüfung; Überschreiben der Regeln nur mit `reservation.override` (Audit). | 4 |
| RES-045 | MUST | Status und Übergänge nach §6. | 4 |
| RES-046 | SHOULD | Automatische Markierung „verspätet“ nach X Minuten; Vorschlag „No-show“ nach Y Minuten (Bestätigung durch Person). | 4 |
| RES-047 | MUST | Walk-in in maximal 3 Tipps (Personen → Tisch → setzen). | 4 |
| RES-048 | MUST | Interne Notizen, Gastnotizen, operativer Allergiehinweis, Tags, Historie aller Änderungen. | 4 |
| RES-049 | MUST | Telefonische Reservierung durch Host mit Gästesuche/-anlage. | 4 |
| RES-050 | MUST | Gleichzeitige Änderungen (online/intern): optimistische Sperre, keine stille Überschreibung (OFF-008). | 4 |
| RES-051 | MUST | Duplikaterkennung von Gästen bei Erfassung (GST-006). | 4 |
| RES-052 | MUST | „Setzen“ öffnet bzw. verknüpft die Bestellung am Tisch und übernimmt Gästezahl und Allergiehinweis (POS-021). | 4 |
| RES-053 | SHOULD | Tagesliste/Servicebriefing drucken. | 4 |
| RES-054 | MUST | Suche nach Name, Telefon, E-Mail, Datum. | 4 |
| RES-055 | MUST | Quelle je Reservierung (Widget, Telefon, Walk-in, E-Mail, Import, intern). | 4 |
| RES-056 | MUST | Teilweise Ankunft (z. B. 3 von 6 Gästen) mit späterer Ergänzung. | 4 |
| RES-057 | MUST | Benachrichtigungen bei Bestätigung, Änderung, Stornierung, Erinnerung (NOT-003). | 4 |

## 5. Automatische Tischzuweisung (RES-060 bis RES-069)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RES-060 | MUST | Vorschlag aus Einzeltischen und definierten Kombinationen nach dem Verfahren unten; Ergebnis mit Begründung (welche Regeln, welche Kosten). | 4 |
| RES-061 | MUST | Harte Bedingungen: Platzspanne, Verfügbarkeit über die ganze Dauer inkl. Folgereservierungen, Rollstuhl → nur barrierefreie Tische, Kinderwagen → nur geeignete Tische, Bereich offen. | 4 |
| RES-062 | MUST | Weiche Kriterien mit konfigurierbaren Gewichten: ungenutzte Plätze, Blockierung großer Tische/Kombinationen, Bereichswunsch, bevorzugte Tische des Gastes, Tischpriorität, Lücken im Zeitplan des Tisches. | 4 |
| RES-063 | MUST | Deterministisch: gleiche Eingaben → gleicher Vorschlag (Gleichstand nach Tischpriorität, dann Tisch-ID). | 4 |
| RES-064 | MUST | Manuelle Zuweisung hat Vorrang und wird nicht automatisch überschrieben. | 4 |
| RES-065 | COULD | Neuoptimierung eines ganzen Service auf Knopfdruck (nur nicht manuell zugewiesene Reservierungen). | 4 |
| RES-066 | OUT_OF_SCOPE | Automatische Bildung spontaner, nicht definierter Tischkombinationen. | – |

### 5.1 Verfahren

```
Kandidaten = Tische ∪ definierte Kombinationen,
             die alle harten Bedingungen (RES-061) erfüllen
für jeden Kandidaten k:
  kosten(k) = w1 · (seatsMax(k) − Personen)            # ungenutzte Plätze
            + w2 · grosserTischMalus(k)                # Blockierung großer Tische
            + w3 · (Bereichswunsch erfüllt ? 0 : 1)
            + w4 · (bevorzugter Tisch des Gastes ? −1 : 0)
            + w5 · (1 / Tischpriorität)
            + w6 · fragmentierung(k, Zeitfenster)      # entstehende unbrauchbare Lücken
Vorschlag = Kandidat mit minimalen Kosten (Gleichstand → Priorität, dann ID)
kein Kandidat → „keine automatische Zuweisung möglich“ (manuell)
```

Die Gewichte `w1…w6` sind konfigurierbar; Standardwerte werden mit einem Testkatalog
(TST-040, mindestens 30 Fälle aus dem echten Tischplan) abgestimmt.

## 6. Status und Übergänge

```mermaid
stateDiagram-v2
  [*] --> PENDING_DEPOSIT: Anzahlung nötig
  [*] --> CONFIRMED: keine Anzahlung
  PENDING_DEPOSIT --> CONFIRMED: Zahlung eingegangen
  PENDING_DEPOSIT --> CANCELLED: Halt/Frist abgelaufen
  CONFIRMED --> LATE: Ankunftszeit + X min
  CONFIRMED --> PARTIALLY_ARRIVED
  CONFIRMED --> ARRIVED
  LATE --> ARRIVED
  LATE --> NO_SHOW: manuell bestätigt
  PARTIALLY_ARRIVED --> SEATED
  ARRIVED --> SEATED
  CONFIRMED --> SEATED: direkt gesetzt
  SEATED --> COMPLETED: Tisch geschlossen
  CONFIRMED --> CANCELLED
  LATE --> CANCELLED
  NO_SHOW --> [*]
  COMPLETED --> [*]
  CANCELLED --> [*]
```

Jeder Übergang wird mit Person/Quelle und Zeit in der Historie gespeichert. Ein
Rücksprung (z. B. irrtümlich „No-show“) ist ein neuer Übergang mit Grund, kein Löschen.

## 7. Portale und Kanäle

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| RES-070 | OUT_OF_SCOPE | Anbindung von Reserve with Google, TheFork oder anderen Portalen – erst nach Klärung Q-MIG-04 und erneuter Entscheidung. | – |
| RES-071 | MUST | Reservierungen aus anderen Kanälen (E-Mail, Telefon, Social Media) werden manuell mit Quelle erfasst. | 4 |
