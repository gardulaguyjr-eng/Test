# Phase 3 – Arbeitsplan

Stand: 2026-12-21 · Grundlage: ROADMAP.md (Phase 3), ACCOUNTING_REQUIREMENTS.md, PAYMENT_STRATEGY.md,
PRINTING_STRATEGY.md, OFFLINE_STRATEGY.md, DATABASE_MODEL.md (§3.6, §3.7), SECURITY.md, TEST_STRATEGY.md,
DECISION_LOG.md (bis DEC-063), OPEN_QUESTIONS.md und der Code-Stand von Commit a39b033.

## 1. Ausgangslage

- Git: Branch `claude/peaceful-goldberg-cjxxg1`, sauber, Stand a39b033. Phase 2 vom Betreiber freigegeben
  (2026-12-21); offen bleiben die manuellen Abschnitte G (blockiert durch Q-TEC-01/K-44) und I (echte Hardware).
- Vorhanden und Grundlage für Phase 3:
  - `packages/domain`: Preise, Steuern (`PER_RATE`, DEC-063), Rabattverteilung, Menüaufteilung,
    Bestell-Zustandsautomat mit Befehlen `order.*` und `table.setStatus`.
  - `packages/offline-sync`: Journal mit `locationSeq`, Umschlag mit UUIDv7, Upload/Download.
  - `apps/local-bridge`: Befehlsannahme, PIN, Rechte-Schnappschuss, Druckwarteschlange, Sicherung.
  - `apps/api`: `domain_events` (append-only), `orders`-Sicht, Konfliktliste, Heartbeat.
  - `packages/printing`: ESC/POS-Renderer, Bon-Layouts, Simulator.
  - `apps/pos-web`: Tischplan, Bestellbildschirm, Senden, Storno mit Freigabe.
  - Rechte `payment.*`, `invoice.*`, `cash.*`, `voucher.*`, `report.financial.view`, `audit.view` sind seit
    Phase 1 im Katalog.
- **Keine destruktiven Änderungen geplant.** Alle Migrationen fügen nur Tabellen, Spalten mit Standardwert
  oder Indizes hinzu. Bestehende Befehle und Tabellen bleiben unverändert (rückwärtskompatibel); neue
  Befehle erhalten neue Typen im selben Journal.

## 2. Grundentscheidung zur Verteilung (DEC-064, angenommen)

| Was | Wo entschieden | Begründung |
|---|---|---|
| Belegnummer, Beleg-Snapshot, Hash | **Bridge** (INV-005) | Kassenbelege müssen offline entstehen (OFF-011); ein Vergabepunkt je Standort hält die Kreise lückenlos. |
| Barzahlung, Kassensitzung, Schublade, Z-Bericht | **Bridge** | offline nötig; Z-Bericht aus dem lokalen Journal. |
| Kartenzahlung | **Cloud** (Bridge leitet weiter) | Anbieter-API braucht Internet (PAY-015); Webhooks kommen in der Cloud an. |
| Gutscheinsaldo und Einlösung | **Cloud** | Gutscheine gelten auch online (Phase 4); ohne Internet keine Einlösung (DEC-016, VOU-017). |
| Anzahlungs-Ledger | **Cloud** | Zahlung online in Phase 4; Verrechnung am POS als Zahlungsart `DEPOSIT` über die Bridge. |
| Finanztabellen, Berichte, Export | **Cloud**, aus `domain_events` nachgebildet | eine Quelle der Wahrheit; Berichte reproduzierbar (RPT-009). |

Folge: Neue Befehle (`bill.*`, `payment.*`, `cash.*`, `day.*`) laufen durch denselben Zustandsautomaten in
`packages/domain` auf Bridge und Cloud. Die Cloud prüft beim Nachspielen, dass Nummern, Summen und Hashes
der Bridge übereinstimmen (sonst Konflikt, OFF-008).

## 3. Module und Reihenfolge

Jedes Modul wird mit Tests, Migration (falls nötig), Dokumentation und eigenem Commit abgeschlossen.

**Stand:** Module 3.1 bis 3.7 und 3.8a abgeschlossen; als Nächstes 3.8b (E-Mail-Versand, offene Posten, QR-Code, Gutschrift bei Gutscheinverkauf). Z-Berichte und Geschäftstage (in 3.4 geplant) folgen mit 3.9, wo sie entstehen.

| # | Modul | Anforderungen | Ergebnis |
|---|---|---|---|
| 3.1 | Beleglogik (`packages/domain`, `receipt-engine`) | INV-001…003, 009, 014, 018, TAX-006, 009, 010, TST-041 (Entwurf) | Teilen nach Sitzplatz, Artikeln (Bruchteile), N Personen, Betrag – Summe exakt; Beleg-Snapshot; Steuerzusammenfassung je Beleg; kanonisches JSON + SHA-256; Steuer-Testkatalog ≥ 50 Fälle als Datei für den Fiduciaire |
| 3.2 | Zahlungs- und Kassenlogik (`packages/domain`) | PAY-005, 009, 010, 020, CASH-006…009, 012 (Berechnung) | Zahlungs-Zustandsautomat (nur vorwärts); Restbetrag; Trinkgeld getrennt; erwarteter Kassenbestand; Stückelung; Z-/X-Berechnung als reine Funktionen |
| 3.3 | Belege und Bargeld auf der Bridge | INV-002, 004, 005, 010…013, 017, 020, CASH-001…005, 007…011, 015, POS-024, PRT-013, 014, GEN-005, OFF-011 | Befehle `bill.*`, `payment.cash`, `cash.*`; Nummernkreise mit Vergabenachweis in SQLite; Belegdruck, Duplikate, Gutschrift/Storno, Schublade, Schulungsmodus, Tisch schließen |
| 3.4 | Finanztabellen in der Cloud | DB-007, 013, 016, INV-004 (Lückencheck), OFF-027, BAK-009 | Migration: Belege, Zahlungen, Statuswechsel, Erstattungen, Kassen, Sitzungen, Bewegungen, Zählungen, Z-Berichte, Nummernvergaben, Geschäftstage – append-only per Trigger und Rechte; Nachbildung aus `domain_events`; täglicher Lückencheck (BullMQ) |
| 3.5 | Zahlungsanbieter-Schnittstelle | PAY-001…008, 011, 012, 014…016, 021, 023, 024, SEC-015, MON-008, TST-014, 020…024 | `PaymentProvider` + Simulator-Anbieter; Kartenzahlung Bridge → Cloud → Anbieter; Webhooks (Signatur, Deduplizierung, nur vorwärts); Abfrage bei `UNKNOWN`; `CARD_MANUAL`; Terminal je Gerät; Tagesabgleich; Kartendaten-Filter |
| 3.6 | Gutscheine | VOU-001…003, 005…010, 012 (PDF/Druck), 013…016, 018, 019, CAT-017, MIG-005, SEC-010, TST-026 | Ledger, Code mit Prüfziffer, verschlüsselter Code mit Schlüsselversion, Verkauf am POS, Einlösung idempotent (nur online), Verlängern/Stornieren/Erstatten, Sperre bei Fehlversuchen, Import, Verbindlichkeit zum Stichtag |
| 3.7 | Anzahlungs-Ledger (Basis) | DEP-003, 005, 006, 008, 009, 011, 013 | Anzahlung im Backoffice anlegen (Reservierungsbezug folgt in Phase 4), eindeutige Referenz, Zahlungsart `DEPOSIT`, Erstattung, Bestand zum Stichtag |
| 3.8 | Rechnungen für Firmen, PDF, E-Mail | INV-006…008, 015, 019, GST-008, I18N-007, PRT-015, 023 | Firmenkunden, Pflichtfeldprüfung je Vorlage, PDF-Beleg, E-Mail-Warteschlange (Entwicklungs-Provider bis NOT-001), offene Posten, QR-Code |
| 3.9 | Tagesabschluss und Z-Bericht | CASH-011, 012, INV-012, OFF-027, TST-025 | Abschluss je Standort/Geschäftstag auf der Bridge, fortlaufende Z-Nummer, Snapshot + Hash, Korrektur im neuen Tag, Cloud-Bestätigung |
| 3.10 | Berichte und Export-Basis | RPT-001…005, 008…012, ACC-001, 002, 004…006, TAX-007, STF-005, 006, AUD-005, 008 | Berichte je Zeitraum/Raum/Tisch/Mitarbeiter/Artikel/Kategorie/Zahlungsart, Steuer, Trinkgeld, Stornos, Kennzahlen; CSV/XLSX/PDF; Prüfsumme; Buchhaltungs-CSV mit Begleitdatei; Audit-Auswertung und -Export |
| 3.11 | Oberflächen | POS-024, PAY-021, CASH-*, VOU-*, RPT-012 | POS: Zwischenrechnung, Teilen, Bezahlen (bar, Karte, Gutschein, Anzahlung, extern), Status der Zahlung, Kassensitzung, X/Z; Backoffice: Belegarchiv, Kassen, Gutscheine, Anzahlungen, Berichte, Einstellungen (Nummernkreise, Zahlungsarten, Firmendaten, Belegvorlage) |
| 3.12 | Fiskal-Schnittstelle, Gesamttests, Abnahme | ARC-015, TST-020…026, Abnahmekriterien 1–7 | `FiscalAdapter` mit Leer-Implementierung; 10 000 Belege mit 2 Geräten und Internetausfall; Unveränderbarkeit; Berichte zweimal → gleiche Prüfsumme; manueller Abnahmeplan |

Zurückgestellt bzw. abhängig von Antworten: POS-025 Personalessen (Q-FUN-02), CASH-003 Kellner-Portemonnaie
(Q-OPS-05), PAY-022 weitere Zahlungsmittel (Q-PAY-03) – technisch als `EXTERNAL` mit Bezeichnung vorbereitet.

## 4. Betroffene Datenmodelle (neu, additive Migrationen)

- **Cloud (PostgreSQL), append-only mit Trigger:** `invoices`, `invoice_duplicates`, `provisional_bills`,
  `payments`, `payment_status_changes`, `refunds`, `provider_events`, `cash_movements`, `cash_counts`,
  `cash_session_openings`, `cash_session_closings`, `z_reports`, `number_allocations`, `voucher_entries`,
  `deposit_entries`.
- **Cloud, veränderlich mit `version`:** `number_sequences` (Konfiguration), `cash_registers`,
  `payment_terminals`, `payment_provider_configs` (ohne Geheimnisse; diese im Secret-Store), `vouchers`
  (nur Stammdaten; Saldo nur aus Einträgen), `deposits`, `company_customers`, `receipt_templates`,
  `business_days`.
- **Bridge (SQLite):** Nummernkreise und Vergaben, Belege, Zahlungen, Kassensitzungen und -bewegungen,
  Z-Berichte – Teilmenge mit identischen Feldnamen und IDs (DB-017).
- **Bestehend, nur ergänzt:** `orders` erhält Bezug zu Belegen und Bezahlstatus (Spalten mit Standardwert).

## 5. Betroffene Schnittstellen

- **Bridge LAN (`/lan/v1`)**: neue Befehlstypen über den bestehenden Befehlsweg; `GET` für Belege,
  Kassensitzung, X-Bericht; Kartenzahlung starten und Status abfragen (über die Cloud).
- **Cloud (`/api/v1`)**:
  - Gerät (Bridge): Kartenzahlung anlegen/abfragen/stornieren, Gutschein prüfen/einlösen, Anzahlung verrechnen.
  - Anbieter: `POST /payments/webhooks/:provider` (öffentlich, nur mit gültiger Signatur; in
    `docs/security/public-endpoints.md` aufgenommen).
  - Backoffice: Belege (lesen, Duplikat, PDF, E-Mail), Kassen und Sitzungen (lesen), Gutscheine,
    Anzahlungen, Firmenkunden, Nummernkreise, Terminals, Belegvorlagen, Berichte, Exporte, Audit-Auswertung.
- OpenAPI wird erweitert; die automatische Berechtigungsmatrix deckt jede neue Route ab (TST-006).

## 6. Risiken

| Risiko | Folge | Maßnahme |
|---|---|---|
| Zahlungsanbieter unbekannt (Q-PAY-01) | Kein echter Kartenanbieter testbar | Schnittstelle + Simulator mit allen Störfällen (PAY-003); echter Adapter nach Entscheidung. Abnahmekriterium 5 wird mit dem Simulator erfüllt. |
| Pflichtangaben und Firmendaten fehlen (Q-LEG-02, Q-LEG-11) | Musterbelege nicht abnahmefähig (Kriterium 8) | Belegvorlage mit konfigurierbaren Pflichtfeldern; fiktive Firmendaten in Testdaten; Musterbelege für den Fiduciaire erzeugen. |
| Steuerliche Behandlung von Gutscheinen, Anzahlungen, Trinkgeld offen (Q-LEG-03, Q-LEG-08) | Falsche Steuerbuchung | Konfigurierbar (TAX-008); vorläufige Standards (siehe §7); Steuer-Testkatalog an den Fiduciaire (TAX-011, Kriterium 6). |
| Nummernvergabe offline | Lücken oder Doppelungen | Vergabe nur auf der Bridge, in derselben SQLite-Transaktion wie Beleg und Journal; Vergabenachweis; Lückencheck; Test mit 10 000 Belegen. |
| Bridge fällt aus | Keine Belege | Notfall mit Papierquittung (OFF-015) folgt in Phase 7; bis dahin dokumentierte Einschränkung. |
| Unveränderbarkeit vs. Datenschutz | Personendaten in Belegen (Firmenkunde) | Snapshot nur mit nötigen Feldern; Anonymisierung von Gästedaten außerhalb der Belege (Phase 4). |
| Fiskalisierungspflicht (Q-LEG-01) | Umbau nötig | `FiscalAdapter` mit Leer-Implementierung an jeder Belegausgabe. |
| Doppelte Zahlung bei Netzwerkfehlern | Gast zahlt zweimal | Idempotenzschlüssel je Versuch, Status `UNKNOWN` → Abfrage, kein neuer Versuch vor definitivem Ausgang (PAY-006/007). |
| Umfang | Phase 3 ist ähnlich groß wie Phase 2 | Module einzeln abschließen; Zwischenberichte nach jedem Modul. |

## 7. Vorläufige Standards (DEC-065, angenommen bis Bestätigung Fiduciaire)

Alle Werte sind konfigurierbar und werden bis zur Antwort als Standard verwendet:

1. Nummernkreise je Standort und Belegart (Kassenbeleg, Rechnung, Gutschrift), Präfix mit Jahr, kein
   Rücksetzen zum Jahreswechsel ohne Freigabe (Q-LEG-05).
2. Ein Beleg je Teilrechnung, mehrere Zahlungen je Beleg; beim Teilen nach Betrag anteilige
   Steueraufteilung je Satz (Q-LEG-12).
3. Trinkgeld getrennt von Umsatz, je Mitarbeiter, nicht steuerbar (Q-LEG-08).
4. Gutscheine als Mehrzweckgutschein: Verkauf ohne Umsatzsteuer, Besteuerung bei Einlösung; Gültigkeit
   3 Jahre; keine Barauszahlung des Restwerts; Erstattung nur mit Berechtigung (Q-LEG-03, Q-LEG-09).
5. Anzahlungen ohne Umsatzsteuer bei Eingang, Besteuerung über die Endrechnung (Q-LEG-03).
6. Gemeinsame Kassenlade je Kasse (Q-OPS-05); Schublade über Drucker-Impuls (Q-HW-03).
7. Offene Bestellungen blockieren den Tagesabschluss (CASH-011).
8. Keine Bargeldrundung (INV-014).

## 8. Fragen an den Betreiber (nicht blockierend für den Start)

Q-PAY-01/05 (Anbieter, Terminals), Q-LEG-02 und Q-LEG-11 (Pflichtangaben, Firmendaten), Q-LEG-01
(Fiskalisierung), Q-LEG-03 (Steuersatz-Tabelle), Q-MIG-05 (bestehende Gutscheine), Q-FUN-02
(Personalessen), Q-PAY-03 (weitere Zahlungsmittel), Q-HW-03 (Kassenschublade).
