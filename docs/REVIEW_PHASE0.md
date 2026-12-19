# Prüfbericht zur Phase-0-Analyse

Stand: 2026-12-19 · Geprüft: alle Dokumente in `docs/phase-0/` (Version vom 2026-12-19)

Dieser Bericht hält fest, was bei der Prüfung der ersten Analyse auf
**Widersprüche**, **fehlende Funktionen** und **unnötige Komplexität** gefunden
wurde und wie es in den neuen Dokumenten unter `docs/` behoben ist. Die neuen
Dokumente sind ab jetzt maßgeblich; `docs/phase-0/` bleibt als Verlauf erhalten.

## 1. Widersprüche

| Nr. | Befund | Auflösung | Dokument / Entscheidung |
|---|---|---|---|
| W-01 | **Anzahlungen in Phase 3, Reservierungen erst in Phase 4.** Anzahlungsregeln hängen an Reservierungen. | Phase 3 baut Anzahlungs-Ledger und Verrechnung auf der Rechnung; Regeln, Erhebung und Online-Zahlung kommen mit Phase 4. | ROADMAP, DEC-012 |
| W-02 | **Online-Gutscheinverkauf in Phase 3, die öffentliche Webseite erst in Phase 4.** | Verkauf und Einlösung im POS in Phase 3, Online-Shop in Phase 4 mit `reservation-web`. | ROADMAP, DEC-012 |
| W-03 | **Produktionsplanung (Phase 5) braucht Rezeptskalierung, Rezepturen kommen erst in Phase 6.** | Produktionsplanung wandert in Phase 6 zu Lager/Rezepturen. Phase 5 = KDS + Gruppen/Events. | ROADMAP, DEC-013 |
| W-04 | **Ein Nummernkreis, zwei Vergabestellen:** Die Bridge sollte alle Rechnungsnummern vergeben, Online-Verkäufe (Gutscheine, Anzahlungen) entstehen aber in der Cloud. | Jeder Nummernkreis hat **genau eine** Vergabestelle (Bridge **oder** Cloud). Online-Belege bekommen einen eigenen Kreis. | ACCOUNTING_REQUIREMENTS INV-005, DEC-006 |
| W-05 | **Allergien:** Die Küche muss Allergien auf dem Bon deutlich sehen, gleichzeitig sollten Allergien nur mit `guest.sensitive.view` sichtbar sein. | Zwei getrennte Dinge: **operativer Allergiehinweis** an Bestellung/Bon (sichtbar für alle, die die Bestellung bearbeiten, ohne Gästeprofil) und **Gesundheitsdaten im Gästeprofil** (geschützt). Beim Setzen wird der Hinweis aus der Reservierung in die Bestellung übernommen. | SECURITY PRV-010/011, DEC-014 |
| W-06 | **Regel 25 „Alle API-Endpunkte benötigen Authentifizierung“** gegenüber dem öffentlichen Widget und dem Gutscheinshop. | Öffentliche Endpunkte werden als eigene, eng begrenzte Klasse definiert: öffentlicher Mandantenschlüssel, Captcha, Rate Limit, nur minimale Daten; Self-Service-Links über signierte, ablaufende Tokens. Diese Ausnahme braucht Ihre Freigabe. | SECURITY SEC-016, DEC-015 |
| W-07 | **Kartenzahlung:** Ein Diagramm zeigte POS ↔ Terminal direkt im LAN, der Ablauf dagegen über die Cloud. | Standard: Ablauf über die Cloud-API des Anbieters (Karte braucht ohnehin Internet). LAN-Anbindung nur, falls der gewählte Anbieter sie verlangt. | PAYMENT_STRATEGY, DEC-008 |
| W-08 | **Gutscheineinlösung offline:** Die Matrix sagte „nur gegen Bridge“, das Datenmodell „Cloud führend“. Die Bridge hat aber keine Kopie aller Gutscheine. | Standard: Einlösung nur online (Cloud). Offline-Einlösung ist eine Betreiber-Entscheidung mit Betragslimit. | PAYMENT_STRATEGY VOU-017, DEC-016 |
| W-09 | **Reservierungen offline:** Der Status am Ort soll offline änderbar sein, gleichzeitig nimmt das Widget in der Cloud weiter Buchungen an. | Feste Konfliktregel: Ankunfts-/Sitzstatus vom Ort gewinnt; online während des Ausfalls eingegangene Stornos und Neubuchungen werden nach Wiederverbindung markiert. Der POS zeigt das Alter der Reservierungsliste. | OFFLINE_STRATEGY OFF-013/014 |
| W-10 | **⛔-Blocker zu breit:** Zahlungsanbieter und Drucker waren als Blocker für Phase 1 markiert, werden aber erst in Phase 2/3 gebraucht. | Blocker je Phase neu zugeordnet. Für Phase 1 nötig sind nur noch: Repository, Team/Betrieb und (für Staging am Ende der Phase) Hosting. | OPEN_QUESTIONS |
| W-11 | **„Z-Bericht“ und „Tagesabschluss“** waren uneinheitlich (pro Kasse oder pro Standort?). | Kassensitzung je Kasse → Sitzungsabschluss. Tagesabschluss je Standort und Geschäftstag → **Z-Bericht** (fortlaufend nummeriert). X-Bericht = Zwischenstand ohne Abschluss. | ACCOUNTING_REQUIREMENTS CASH-* |
| W-12 | Die **Auto-Logout-/PIN-Anforderungen** standen doppelt (POS und Auth). | Jede Anforderung ist nur noch in **einem** Dokument definiert, andere verweisen per ID. | alle |
| W-13 | **Begründung für React Native** stützte sich auf Datenverlust auf dem iPad. Mit der Bridge als Hub und der Outbox bis zur Cloud-Quittung ist dieses Risiko deutlich kleiner. | Die Empfehlung bleibt React Native (Terminal-SDKs, Kiosk-Modus, dauerhafter Speicher), die Entscheidung ist aber offen und mit ehrlicher Abwägung dokumentiert. Eine PWA ist eine vertretbare Alternative. | ARCHITECTURE, DEC-002 |

## 2. Fehlende Funktionen (ergänzt)

| Nr. | Ergänzung | ID |
|---|---|---|
| F-01 | **Rabatte und „offert“** (Position/Rechnung, % oder Betrag, mit Grund, Grenzen je Rolle) fehlten in der Matrix. | POS-015 |
| F-02 | **Manager-Freigabe am Gerät** (berechtigte Person bestätigt eine einzelne Aktion per PIN, z. B. Storno) | POS-016, PERM-005 |
| F-03 | **Tisch an anderen Mitarbeiter übergeben** | POS-020 |
| F-04 | **Steueraufteilung bei Menüs** mit Bestandteilen zu unterschiedlichen Sätzen (z. B. Menü mit Wein) | TAX-005 |
| F-05 | **Rabatte mindern die Steuerbemessung anteilig je Satz** | TAX-009 |
| F-06 | **Schulungsmodus** ohne echte Belege und Nummern | GEN-005, INV-017 |
| F-07 | **X-Bericht** (Zwischenbericht ohne Abschluss) | CASH-008 |
| F-08 | **Offene Bestellungen beim Tagesabschluss** (sperren oder mit Warnung übertragen) | CASH-011 |
| F-09 | **Offene Posten** für Firmenkunden (Rechnung jetzt, Zahlung später per Überweisung) | INV-019 |
| F-10 | **Täglicher Abgleich Zahlungsanbieter ↔ BOHO OS** | PAY-012 |
| F-11 | **Manueller Karten-Notfallablauf** (eigenständiges Terminal, wenn die Integration ausfällt) | PAY-016 |
| F-12 | **Reservierung ↔ Bestellung verknüpfen** (Voraussetzung für Gästeumsatz, Lieblingsartikel, Durchschnittsbon) | POS-021, RES-052 |
| F-13 | **Taktung der Ankünfte (Pacing)** je Zeitfenster, damit die Küche nicht überlastet wird | RES-005 |
| F-14 | **Besondere Bedürfnisse im Widget** (Rollstuhl, Kinderwagen), die die Tischzuweisung braucht | RES-025 |
| F-15 | **Temporärer Halt** einer Reservierung während der Online-Zahlung | RES-035 |
| F-16 | **LAN-Verschlüsselung** Bridge ↔ Geräte (das Restaurant-WLAN gilt nicht als vertrauenswürdig) | SEC-003 |
| F-17 | **Offline-Anmeldung:** PIN-Hashes und Rechte-Schnappschuss auf der Bridge, mit Gültigkeitsgrenze | AUTH-014, PERM-007 |
| F-18 | **SUPER_ADMIN ohne Standardzugriff** auf Gäste- und Finanzdaten (Notfallzugang mit Audit) | PERM-002 |
| F-19 | **Erneute Anonymisierung nach einer Wiederherstellung** aus einem älteren Backup | DR-006 |
| F-20 | **Meldeprozess für Datenschutzverletzungen** (Frist an die CNPD) | SEC-023 |
| F-21 | **Bridge-Updates** nur außerhalb des Service, mit Rollback | OPS-007, OFF-024 |
| F-22 | **Zeichensatz der Bondrucker** für französische, deutsche und luxemburgische Sonderzeichen | PRT-016 |
| F-23 | **Unbekannter Druckausgang** (Drucker bestätigt nicht): lieber gekennzeichnet nochmal drucken als einen Bon verlieren | PRT-011 |
| F-24 | **Kontoverknüpfung (Account-Mapping)** für den Fiduciaire-Export | ACC-003 |
| F-25 | **Bewertungsmethode des Lagers** (z. B. gleitender Durchschnitt) muss festgelegt werden | STK-018, Q-STK-02 |
| F-26 | **Marketing-Kampagnen** waren unklar: Einwilligungen werden erfasst, aber ein Newsletter-Versand ist nicht gefordert. | NOT-009 = OUT_OF_SCOPE, Export der Kontakte mit Einwilligung = SHOULD |

## 3. Unnötige Komplexität (entfernt oder vereinfacht)

| Nr. | Vorher | Jetzt | Begründung |
|---|---|---|---|
| K-01 | Hybrid Logical Clock + Geräte-Sequenz + Versionen | **Bridge vergibt eine fortlaufende Standort-Sequenz**; Geräte nur Ereignis-ID (UUIDv7) | Die Bridge ist pro Standort der einzige Schreiber, also reicht ihre Reihenfolge. |
| K-02 | Notfall-Nummernkreis pro Gerät bei Bridge-Ausfall | **Ersatz-Bridge (Cold Standby)** + Geräte-Outbox bis zur Cloud-Quittung | Vermeidet rechtlich unklare Parallelkreise; der Bridge-Ausfall ist ein Hardware-Fall, kein Internet-Fall. |
| K-03 | Drei Ereignisprotokolle (OrderEvent, SyncEvent, AuditLog) | **Ein Domänen-Journal** (Sync + Bestellverlauf) + **ein Audit-Log** | Weniger Doppelbuchung von Daten, weniger Drift. |
| K-04 | Volle Offline-Datenbank auf jedem Tablet | **Tablets = Thin Clients** mit Outbox + Lese-Cache; volle lokale Datenbank nur auf der Bridge | Ein lokales Schema statt zwei; einfacher zu testen. |
| K-05 | Bridge-Technik offen (NestJS oder Fastify) | **NestJS** (Standalone-App) | Gleiche Konzepte und Module wie die Cloud-API. |
| K-06 | Übersetzungstabelle oder JSON | **JSON-Spalte je übersetzbarem Feld** (`{fr,de,en,lb}`) | Einfacher, genügt für vier Sprachen. |
| K-07 | Audit-Hash-Kette je Mandant (zwingt alle Schreibvorgänge in eine Reihe) | Append-only + DB-Rechte = MUST; Hash-Kette **je Quelle** (Bridge/Cloud) = SHOULD | Vermeidet einen Engpass, Manipulationsschutz bleibt erhalten. |
| K-08 | Automatische Tischzuweisung auch mit spontan gebildeten Kombinationen | Automatisch **nur mit definierten Kombinationen**; spontanes Zusammenlegen bleibt manuell | Der Suchraum bleibt klein und erklärbar. |
| K-09 | Prognosebasierte Produktionsplanung | Einfache Regel (erwartete Gäste × historischer Verkaufsmix) als SHOULD | Echte Prognosemodelle bringen hier keinen belegbaren Nutzen. |
| K-10 | Wetterautomatik | Manueller Schalter (MUST), Automatik = OUT_OF_SCOPE | Weniger externe Abhängigkeiten. |
| K-11 | Mandantenfähigkeit inkl. Selbstregistrierung (implizit) | Nur technische Mandantentrennung; Selbstregistrierung, Mandantenabrechnung = OUT_OF_SCOPE | Nur BOHO ist geplant. |
| K-12 | Kassenlade **und** Kellner-Portemonnaie sofort | Gemeinsame Kassenlade = MUST; Kellner-Portemonnaie = SHOULD, nach Antwort auf Q-OPS-05 | Nur bauen, was gebraucht wird. |
| K-13 | Historische Lightspeed-Umsätze migrieren | OUT_OF_SCOPE; Lightspeed-Export wird archiviert | Hoher Aufwand, wenig Nutzen; Berichte der Vergangenheit bleiben im Archiv. |
| K-14 | Phase 1 braucht Hosting | Phase 1 läuft lokal + CI; Hosting erst für Staging am Ende der Phase | Früherer Start möglich. |

## 4. Offene Restpunkte

Die Prüfung hat keine neuen Blocker erzeugt. Alle Punkte, die eine fachliche
oder rechtliche Antwort brauchen, stehen in `OPEN_QUESTIONS.md`, alle Weichen-
stellungen mit Status in `DECISION_LOG.md`.
