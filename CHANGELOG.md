# Änderungsprotokoll

## 2026-12-21 – Phase 3 (in Arbeit)

- Phase 2 vom Betreiber freigegeben (manuelle Abschnitte G und I offen, siehe PHASE2_ACCEPTANCE.md).
- Arbeitsplan `docs/plans/PHASE3_PLAN.md`; Entscheidungen DEC-064 (Verteilung Bridge/Cloud), DEC-065 (vorläufige Standards), DEC-066 (Simulator statt echtem Kartenanbieter).

**Modul 3.1 – Beleglogik** (abgeschlossen)
- `packages/domain/src/billing`: abrechenbare Positionen (Stornomengen ausgenommen, Bestellrabatt anteilig,
  Menüs anteilig nach Einzelpreisen); Teilen nach Sitzplatz, Artikeln, Bruchteilen, gleichmäßig und nach
  Betrag mit exakter Summe je Steuerklasse; Belegzeilen und Steuerzusammenfassung je Beleg mit Satz-Snapshot;
  Gutschriften voll, je Position und nach Betrag mit den Sätzen des Originals; kanonisches JSON für den
  Belegs-Hash; Beleg-Snapshot-Typ `InvoiceSnapshot` (Schema 1).
- Positions-Snapshot um optionale Felder `menuTaxSplit` und `referencePriceCents` ergänzt (rückwärtskompatibel).
- `@boho/receipt-engine` ist jetzt die Fassade der Beleglogik.
- Steuer-Testkatalog mit 58 Fällen (TAX-011): Generator `scripts/tax-catalog/generate.py` (unabhängige
  Rechnung in Python), Daten `packages/domain/test-data/tax-catalog.json`, lesbare Fassung für den
  Fiduciaire `docs/compliance/tax-test-catalog.md`.
- Beschreibung: `docs/architecture/billing.md`. Neue Einschränkungen K-51, K-52.

**Modul 3.2 – Zahlungs- und Kassenlogik** (abgeschlossen)
- `packages/domain/src/finance`: Zahlungsarten (offline nur Bar, Karte manuell, extern), Zustandsautomat
  mit Vorwärtsregel (veraltete Meldungen werden ignoriert, widersprüchliche Endzustände abgewiesen),
  Deckung und Rest eines Belegs, Barzahlung mit Rückgeld und Trinkgeld, Erstattungsgrenze.
- Kassenbestand aus Bewegungen (Verkauf, Erstattung, Einlage, Ausgabe, Trinkgeld-Auszahlung, Abschöpfung,
  Öffnen ohne Verkauf, Korrektur) mit Grundpflicht; Zählung nach Euro-Stückelung; Differenz.
- Inhalt von X- und Z-Bericht: Umsatz je Satz, Gutschriften, Rabatte, Zahlungsarten, Erstattungen,
  Trinkgeld, Stornos und Retouren, Kassendifferenzen, Gäste, Belegnummernbereiche; Schulungsbelege
  ausgeschlossen; unabhängig von der Reihenfolge der Grunddaten.

**Modul 3.3 – Belege und Bargeld auf der Bridge** (abgeschlossen)
- `packages/domain/src/register`: Kassenbefehle (Teilbelege, Zwischenrechnung, Ausstellen, Bar-/Manuell-/
  Externzahlung, Storno einer Zahlung, Tisch schließen, Gutschrift mit Erstattung, Duplikat, Kassensitzung
  öffnen/bewegen/schließen) im Bestell-Zustandsautomaten; Positionssperren während der Abrechnung;
  `FinanceStamp` mit den Fakten der Bridge; Nummernkreise und SHA-256-Prüfwertkette.
- Validierung: Schemas aller Kassenbefehle, Stempel nur für Bridge/Journal/Cloud; Stammdaten-Abschnitt `finance`.
- Druck: Belegvorlagen (Beleg, Duplikat, Zwischenrechnung, Kassenabschluss), Schubladenimpuls ESC p.
- Bridge: Migration 2 (Druckarten RECEIPT/DRAWER, unveränderliches Belegarchiv mit Triggern, Sicherung vor
  der Migration); Stempeln der Kassenbefehle; Belegdruck; LAN-Endpunkte `GET invoices/:id`,
  `GET orders/:id/invoices`.
- Übersetzungen `print.receipt.*` (FR/DE/EN). Tests TST-056…058. Neue Einschränkungen K-53…K-58.

**Modul 3.4 – Finanzdaten in der Cloud** (abgeschlossen)
- Migration `20261224000000_finance` (nur hinzufügend; Prüfregel `orders_status` um CLOSED erweitert):
  `number_sequences`, `cash_registers`, `invoices`, `payments`, `payment_status_changes`, `refunds`,
  `cash_session_events`, `cash_movements`; Finanztabellen append-only per Trigger und Rechten, RLS.
- Abgleich: Belege, Zahlungen, Statuswechsel, Erstattungen, Kassensitzungen und -bewegungen werden je
  Journal-Eintrag abgeleitet und idempotent gespeichert.
- Stammdatenexport mit Abschnitt `finance` (Steuersätze, Rundung, Aussteller, Nummernkreise, Kassen,
  Schulungsgeräte, Tisch nach Abschluss, Geschäftstagbeginn, Belegsprache); neue Einstellungen `finance.*`.
- API: `GET/POST/PATCH /finance/registers`, `GET/POST /finance/sequences`, `GET /finance/invoices`,
  `GET /finance/invoices/:id`, `GET /finance/integrity`. Täglicher Lückencheck im Worker (04:37 Ortszeit).
- Seed: fiktive Nummernkreise T/F/G, fiktiver Aussteller, Kasse am Bardrucker. Test TST-059; K-57 behoben,
  neue Einschränkungen K-59, K-60.

**Modul 3.6b – Gutschein an der Kasse** (abgeschlossen)
- Einlösung als Zahlungsart: Tablet → Bridge `POST /lan/v1/payments/voucher` → Cloud
  `POST /sync/vouchers/redemptions` (Zahlungs-ID als Idempotenzschlüssel, Sperre nach Fehlversuchen je
  Mitarbeiter) → Systembefehl `payment.voucher` mit den Fakten der Cloud im Stempel. Der Code steht nie im
  Journal, im Audit oder in Logs, nur die letzten vier Zeichen.
- Teileinlösung, Rest mit anderer Zahlungsart; höchstens der offene Betrag, kein Trinkgeld, kein Rückgeld;
  nur online (DEC-064), nicht im Schulungsmodus.
- Storno vor Ausstellung: Rückbuchung in der Cloud (`…/reverse`, idempotent), bis bestätigt
  (`payment.voucher.reversed`); übersteht Ausfall und Neustart. Gebucht, aber von der Kasse abgelehnt:
  automatischer Ausgleich, ebenfalls neustartfest.
- Verkauf: Artikel mit Kennzeichen „Gutschein“ (Migration `20261227000000_voucher_sales`, nur hinzufügend;
  nur einfacher oder offener Artikel, ohne Varianten und Optionen, sonst `CATALOG_VOUCHER_INVALID`).
  Fester Wert = einfacher Artikel, frei wählbarer Wert = offener Artikel in der Spanne `voucher.openRange`
  (prüft die Bridge; kein Preisrecht nötig, aber `voucher.sell`). Beim Ausstellen des Belegs entsteht je
  Einheit ein offener Verkauf; die Bridge gibt ihn in der Cloud aus (`POST /sync/vouchers/sales`,
  idempotent über Beleg:Position:Einheit, Gültigkeit nach `voucher.validityMonths`), druckt den
  Gutscheinbon und schreibt `voucher.issued` ins Journal. Ohne Internet bleibt der Verkauf offen und wird
  nachgeholt. Gutschrift eines Gutscheinverkaufs und Bezahlen eines Gutscheinkaufs mit Gutschein werden
  abgelehnt; geteilte Belege mit Gutscheinen ebenfalls.
- Druck: Layout `buildVoucherReceipt` (Wert, Code in Vierergruppen, Gültigkeit, Belegnummer, Hinweis
  „keine Barauszahlung“; FR/DE/EN). Der Code steht nur im Druckauftrag der Bridge; Nachdruck nach unklarem
  Ausgang als Duplikat.
- Testdaten: fiktive Steuerklasse „Gutschein“ mit 0 % und Artikel „Bon cadeau 50 €“.
- Behoben: CI-Schritt Rückverfolgbarkeit schlug fehl, weil Testnamen Entscheidungs-IDs (DEC-064/065) statt
  Anforderungs-IDs trugen; Migration fehlte die Transaktionsklammer (vom Migrationstest erkannt).


**Modul 3.7 – Anzahlungen** (abgeschlossen)
- `packages/domain/src/deposit`: Ledger je Anzahlung (Eingang, Verrechnung, Rückbuchung, Erstattung,
  Aufhebung; Stand und Status nur aus Buchungen, idempotent über Schlüssel), offene Anzahlungen zum Stichtag,
  Zahlungsreferenz `AZ-XXXX-XXXX` mit Prüfzeichen (gleiches Alphabet wie Gutscheine).
- Kasse: Zahlungsart `DEPOSIT` über die Systembefehle `payment.deposit` (Fakt der Cloud im Stempel) und
  `payment.deposit.reversed`; Storno einer Anzahlungszahlung erzeugt eine Rückbuchung. Belege mit
  Gutscheinverkauf nehmen keine Anzahlung an.
- Migration `20261228000000_deposits` (nur hinzufügend): `deposits`, `deposit_entries` mit Prüfung von Referenz,
  Vorzeichen und Zahlungsart, Guthaben-Trigger, nur anfügen, RLS und Spaltenrechten.
- API: `/deposits` (anlegen idempotent, Liste, Detail, Eingang, Erstattung mit Rollengrenze, Aufhebung,
  Gastangaben), `/deposits/liability`; Bridge-Routen `/sync/deposits/lookup`, `/sync/deposits/applications`
  (idempotent über die Zahlungs-ID), Stand und Rückbuchung. Jede Änderung im Audit ohne Personendaten.
- Bridge: `DepositCoordinator` mit Ausgleich (übersteht Neustart) und Rückbuchung nach Storno; LAN-Routen
  `payments/deposit/lookup` und `payments/deposit`.
- Einstellung `deposit.taxTreatment` (nur `ON_FINAL_INVOICE`, DEC-065). Fehlercodes `DEPOSIT_*` (fr/de/en).
- Seed: eine fiktive, bezahlte Anzahlung im Testrestaurant.
- Sicherheit: Override `mysql2 >=3.25.0` (GHSA-f763-mv98-7rv9, transitiv über Prisma; nicht genutzt).
- Tests TST-062. Neue Einschränkungen K-77 bis K-81. Bildschirmfotos der Kassen-App in `docs/user-guides/screenshots`.

**Modul 3.8a – Firmenrechnung, Pflichtangaben, Belegsprache, PDF** (abgeschlossen)
- Beleglogik: Pflichtangaben der Belegvorlage (`InvoiceRules`, Felder `name`, `address`, `vatNumber`,
  `extra.<schlüssel>`); `bill.issue` lehnt fehlende Angaben von Aussteller oder Kunde mit
  `INVOICE_FIELDS_MISSING` ab, bevor eine Nummer vergeben wird. Belegsprache je Beleg (`locale`, I18N-007).
- Bridge: Vorlage aus den Stammdaten im Stempel; Bon in der Sprache des Belegs.
- Migration `20261229000000_business_customers` (nur hinzufügend): Firmenkunden mit Prüfungen, RLS, ohne
  Löschrecht. API `/customers` (Suche, anlegen, berichtigen mit Version, archivieren); Audit ohne E-Mail
  und Notiz. Aktive Firmenkunden ohne Kontaktdaten in den Stammdaten der Bridge.
- Einstellung `finance.invoiceRules` (vorläufiger Standard DEC-067).
- PDF-Rechnung (A4) mit `pdfkit` in `@boho/printing/node`, deterministisch, als Kopie gekennzeichnet;
  Route `GET /finance/invoices/:id/pdf?locale=` (nicht zwischengespeichert).
- Seed: ein fiktiver Firmenkunde. Tests TST-063. Neue Einschränkungen K-82 bis K-84.
**Modul 3.6a – Gutschein-Ledger in der Cloud** (abgeschlossen)
- Domäne `voucher/`: Codes mit 16 Zeichen aus 31 eindeutigen Zeichen (ohne 0/1/I/L/O) und Prüfzeichen
  (gewichtete Summe mod 31: erkennt jede Einzelvertauschung und jede Vertauschung benachbarter Zeichen);
  Ledger mit den Buchungsarten Ausgabe, Import, Einlösung, Rückbuchung, Verlängerung, Storno, Erstattung,
  Verfall, Sperre, Entsperrung; Restwert und Status werden nur aus den Buchungen berechnet (VOU-017).
  Jede Planung ist idempotent über einen Schlüssel; gleicher Schlüssel mit anderem Inhalt ⇒ Konflikt.
- Migration `20261226000000_vouchers` (nur hinzufügend): Tabellen `vouchers` und `voucher_entries`;
  Vorzeichen je Buchungsart, Gültigkeit nur bei Ausgabe/Import/Verlängerung, Trigger gegen negativen
  Restwert (mit Zeilensperre), Buchungen unveränderlich, Gutscheine nicht löschbar; RLS.
- Code nur als HMAC (`VOUCHER_CODE_HASH_KEY`, neu in `.env`) und verschlüsselt gespeichert; Antworten und
  Audit enthalten nur die letzten vier Zeichen (SEC-010, SEC-019).
- API: `GET /vouchers`, `GET /vouchers/:id`, `POST /vouchers/lookup` (Sperre nach 5 Fehlversuchen für
  15 Minuten je Benutzer, jede Prüfung im Audit), `…/extend`, `…/cancel`, `…/refund` (nur mit Einstellung
  `voucher.refundAllowed`, Rollengrenze), `…/block`, `PATCH …/party`, `POST /vouchers/import`
  (wiederholbar, Fehlerliste je Zeile), `GET /vouchers/liability?date=` (Verbindlichkeit zum Stichtag).
- Neues Recht `voucher.import` (Owner, Manager); Einstellungen `voucher.validityMonths` (36),
  `voucher.refundAllowed` (nein), `voucher.purpose` (Mehrzweck), `voucher.openRange` (10–500 €).
- Fehler beim Bau gefunden: Eine wiederholte Verlängerung mit gleichem Schlüssel, aber anderem Datum wurde
  still als erledigt behandelt; jetzt Konflikt `VOUCHER_IDEMPOTENCY_MISMATCH`.
- Tests TST-061: 17 Domänentests, 14 API-Integrationstests (u. a. 6 gleichzeitige Erstattungen),
  2 Datenbanktests, Endpunkt-Matrix um alle Gutschein-Routen erweitert.

**Modul 3.5 – Kartenzahlung über den Zahlungsanbieter** (abgeschlossen)
- Domäne: Befehle `payment.card.start` (Gerät) und `payment.card.status` (nur die Bridge, mit Fakten im
  Stempel); Status nur vorwärts, ein offener Kartenvorgang je Rechnung, Storno einer Kartenzahlung nur über
  Gutschrift; Kartenerstattung `invoice.credit` mit `method: 'CARD'`, endgültig erst nach Bestätigung.
- `@boho/integrations`: Schnittstelle `PaymentProvider` mit `findPayment` und `listTransactions`;
  Simulator mit Terminal (wartet/bezahlt/abgelehnt), Testbeträgen (x,13 € abgelehnt, x,14 € Antwort
  verloren, x,15 € Terminal antwortet nie), signierten Webhooks und Schwärzung der Anbieterdaten.
- Migration `20261225000000_card_payments` (nur hinzufügend): Spalte `cash_registers.terminalId`,
  Tabellen `card_payment_attempts` (Status nur vorwärts per Trigger, kein Löschen) und
  `payment_webhook_events` (einmalig, unveränderlich); RLS.
- API: `POST /sync/payments/card`, `GET /sync/payments/card/:paymentId`, `POST …/cancel`, `POST …/refunds`
  (nur Bridge), öffentlicher Webhook `POST /payments/webhooks/:provider/:tenantId` (Signatur, Duplikate,
  Reihenfolge), `GET /payments/reconciliation` (Tagesabgleich). Einstellung `payment.provider`
  (NONE/SIMULATOR); der Simulator ist in Produktion nie registriert.
- Kartennummernfilter in API und Bridge: Kartennummern (Luhn) und Feldnamen wie `cvv` werden vor jeder
  Verarbeitung mit 400 `CARD_DATA_REJECTED` abgewiesen; gemeldet wird nur der Pfad, mit Audit.
- Bridge: `CardCoordinator` gibt Kartenvorgänge an die Cloud, fragt offene nach, übersteht Neustarts;
  ohne Cloud keine Kartenzahlung (`PAYMENT_OFFLINE`); LAN-Route `POST /lan/v1/payments/:id/cancel`.
- Worker: stündliche Prüfung auf hängende Kartenvorgänge und gescheiterte Erstattungen (Warnung, nur IDs).
- Seed: Demo-Mandant mit Simulator und fiktivem Terminal `SIM-TERM-1`. Tests TST-060 (Domäne, Bridge,
  API, Datenbank, Worker) und TST-020…023. K-55 behoben, neue Einschränkungen K-61 bis K-66.
 und Menüaufteilung

- DEC-063: Der Fiduciaire bestätigt die Vorschläge zu Q-LEG-04 (Steuerrundung je Beleg und Steuersatz) und
  Q-LEG-13 (Menüpreise anteilig nach Einzelpreisen). Keine Codeänderung nötig: beide Verfahren sind bereits
  die Standardwerte in `packages/domain`. Dokumentation angepasst (ACCOUNTING_REQUIREMENTS, OPEN_QUESTIONS,
  architecture/pricing-and-tax).

## 2026-12-20 – Phase 2 (freigegeben 2026-12-21)

Arbeitsplan: `docs/plans/PHASE2_PLAN.md`. Entscheidungen DEC-052 (POS als PWA, Ordner `apps/pos-web`),
DEC-053 (kein Lightspeed-Connector), DEC-054 (vorläufige Standards).

**Modul 2.1 – Preis- und Steuerlogik** (abgeschlossen)
- `packages/domain`: Preislistenwahl nach Bereich, Verkaufsart, Zeitfenster und Priorität; Variantenpreise;
  Verfügbarkeit; Modifier-Prüfung; Rabatte mit Rollengrenze; Positionsbetrag; Menüpreis und
  Steueraufteilung; Steuersatz aus Klasse, Verkaufsart und Datum; Brutto→Netto; Steuerzusammenfassung
  (`PER_RATE`/`PER_LINE`); ganzzahlige Rundung und Verteilung nach größten Resten.
- UUIDv7 über Web-Crypto statt `node:crypto`, damit `domain` auch im Browser (POS) läuft.
- `packages/pricing-engine`, `packages/tax-engine`: Fassaden über `domain` (DEC-004).
- Tests: 135 neue Fälle (TST-042), Abdeckung `domain` 100 % Zeilen / 97,5 % Zweige.
- Dokumentation: `docs/architecture/pricing-and-tax.md`.

**Modul 2.2 – Katalog in der Cloud** (abgeschlossen)
- Migration `20261220000000_catalog` (additiv, 16 neue Tabellen): Steuerklassen und unveränderliche
  Steuersätze mit Gültigkeit, Kategorien (Baum), Gänge, Kennzeichnungen, Modifiergruppen/-optionen,
  Artikel (einfach, offen, Menü), Varianten, Menü-Slots, Preislisten mit Bereich/Verkaufsart/Zeitfenster/
  Priorität, Preise, „ausverkauft“ je Standort, POS-Tastenlayouts. RLS, zusammengesetzte Fremdschlüssel,
  CHECK-Regeln, Teilindizes für eindeutige Preise; `boho_app` darf Stammdaten nicht löschen und
  Steuersätze nur archivieren; `boho_system` hat keinen Zugriff.
- API: 33 Endpunkte unter `/tax/*`, `/catalog/*`, `/history/:resourceType/:id` mit optimistischer
  Sperre (Version), Archivieren statt Löschen, Audit in derselben Transaktion (Preisänderungen mit
  hinzugefügt/geändert/entfernt), Preis- und Steuervorschau zu einem Zeitpunkt.
- Backoffice: Seiten Artikel (inkl. Varianten, Allergene, Kennzeichnungen, Modifier, ausverkauft),
  Kategorien/Gänge/Kennzeichnungen, Modifier, Preislisten mit Preisprüfung, Steuerklassen; Änderungsverlauf.
  Beträge werden ohne Fließkomma erfasst (`lib/money.ts`).
- Seed: fiktiver Katalog für „Bistro Démo“ (fiktive Steuersätze, 8 Artikel, Menü, Happy Hour,
  Take-away), über die App-Rolle mit Mandantenkontext; minimaler Katalog im Isolationsmandanten.
  `pnpm db:seed` ergänzt den Katalog auch in bestehenden Demo-Mandanten (nur wenn noch keiner existiert).
- Tests: 23 API-Integrationstests (TST-043), 7 Datenbanktests, Endpunkt-Matrix um alle Katalog-Routen
  erweitert (401/403/400/fremder Mandant 404), 4 Unit-Tests Betragseingabe, 1 E2E-Ablauf.
- Behoben: `pnpm openapi` rief ein nicht vorhandenes Skript auf und endete trotzdem mit Exit-Code 0;
  der CI-Schritt „OpenAPI aktuell“ war dadurch wirkungslos (die Aktualität prüfte weiterhin der Unit-Test ARC-005). `docs/api/openapi.json` neu erzeugt.
- Behoben: Der Migrationstest erwartete fest zwei Migrationen; er zählt jetzt die vorhandenen Ordner.

**Modul 2.3 – Tischplan, Produktionsstationen, Drucker** (abgeschlossen)
- Migration `20261221000000_floor_stations` (additiv; 7 neue Tabellen, 2 neue optionale Spalten):
  Bereiche, Tische, Tischkombinationen, Produktionsstationen, Drucker, Druckrouten;
  `products.productionStationId`, `pos_layouts.areaId`. RLS, zusammengesetzte Fremdschlüssel (Tisch und
  Bereich am selben Standort), Teilindizes für eindeutige Tisch- und Kombinationsnamen je Standort,
  CHECK-Regeln für Plätze, Geometrie, Port, Papierbreite und Ersatzdrucker; kein Löschen.
- API: 17 Endpunkte unter `/floor/*`, `/stations/*`, `/printers/*`; Tischplan wird in einer Transaktion mit
  Version je Tisch gespeichert (alles oder nichts); Routen je Standort mit Ausnahme je Bereich;
  Ersatzdrucker ohne Kreis; Archivsperren (Bereich mit Tischen, Tisch in Kombination, genutzter Drucker).
- Katalog: Artikel → Produktionsstation (CAT-013), Preislisten und Tastenlayouts mit geprüften Bereichen.
- Backoffice: grafischer Tischplan-Editor (SVG; Ziehen mit Maus/Finger, Pfeiltasten, Drehen mit R),
  Bereiche, Tische, Kombinationen; Seite Stationen und Drucker mit Routen; Station im Artikelformular.
- Seed: fiktiver Plan (Salle, Véranda, Terrasse mit 13 Tischen und 2 Kombinationen), Stationen
  Küche/Bar/Dessert, drei Drucker im Dokumentationsnetz 192.0.2.0/24, Terrassen-Preisliste.
- Tests: 26 API-Integrationstests (TST-044), 5 Datenbanktests, Matrix um 7 Routen mit `:id` erweitert,
  E2E-Ablauf (Tisch per Tastatur verschieben und speichern, Tisch anlegen, Drucker und Route anlegen).
- Behoben (vor Auslieferung, durch die Tests gefunden): Ein neuer Drucker mit Ersatzdrucker wurde
  fälschlich als Kreis abgelehnt.

**Modul 2.4–2.5 – Uploads, Katalog-Import und -Export** (abgeschlossen)
- Migration `20261222000000_files_imports` (additiv; 3 neue Tabellen, 1 neue optionale Spalte):
  `files`, `import_runs`, `import_rows`; `products.imageFileId`. RLS, CHECK-Regeln (nur PNG/JPEG/WebP,
  Speicherort nur bei sauberen Dateien, SHA-256-Format, Status/Übernahmezeit), kein Löschen;
  Importzeilen sind unveränderlich.
- Uploads (SEC-011): Rohdaten-Endpunkt `POST /files` (max. 2 MiB), Typ wird am Inhalt erkannt (nicht an
  Name oder Content-Type), Virenprüfung über `FileScanner` (ClamAV-Adapter, in Entwicklung/CI
  Testscanner mit EICAR-Erkennung); ohne Prüfung keine Annahme (503). Funde werden ohne Inhalt als
  `REJECTED` mit Audit-Eintrag festgehalten. Auslieferung nur als Anhang mit `nosniff` und
  `CSP: sandbox`. Gleiche Datei erneut = derselbe Datensatz. Ablage über `ObjectStorage`
  (lokales Dateisystem; S3-kompatibel nach Hosting-Entscheidung).
- Artikelbild im Katalog (`imageFileId`), nur saubere, nicht archivierte Produktbilder.
- Katalog-Import/-Export (GEN-008, CAT-019, MIG-007, MIG-008): CSV (UTF-8, `;`) und XLSX; Vorschau mit
  Zählern, Kontrollsummen je Preisliste, Fehlern und Änderungen je Zeile; Übernahme alles oder nichts
  und erneut gegen den aktuellen Katalog geprüft (veraltete Vorschau wird abgelehnt); idempotent über
  die SKU; leere Zelle = unverändert, `-` = leeren; Schutz gegen Formel-Injektion beim Export;
  Audit-Einträge mit Lauf-ID als Grund.
- API-Grundlage: Rohdaten-Routen (`rawBody`) und Datei-Antworten (`fileResponse`) im `@Endpoint`,
  OpenAPI dokumentiert beides.
- Backoffice: Bild im Artikelformular; neue Seite „Import / Export“.
- Bibliotheken (MIT, gepflegt): `read-excel-file`, `write-excel-file`, `papaparse` (DEC-056).
- Tests: 12 API-Integrationstests und 15 Unit-Tests (TST-045), 3 Tests der Inhaltserkennung,
  Adaptertests gegen einen nachgebildeten ClamAV-Dienst, 1 Datenbanktest, Matrix um 6 Routen erweitert,
  E2E-Ablauf (Bild hochladen, SVG abgelehnt, Export, fehlerhafter Import verworfen, Import übernommen).
- Behoben: Die Matrix-Prüfung „ungültige Eingabe“ behandelte Rohdaten-Routen wie Lese-Routen.

**Modul 2.6 – Druck-Paket mit Simulator** (abgeschlossen)
- `packages/printing` (bisher Platzhalter): Codepages CP858, CP850, CP437, CP1252, ISO-8859-15 mit lesbarem
  Ersatz fehlender Zeichen; Steuerzeichen aus Freitext werden entfernt; ESC/POS-Befehle; Druckdokument mit
  Umbruch für 80/58 mm; deterministischer Renderer; Parser für Vorschau und Simulator.
- Layouts: Küchenbon (Station, Tisch(e)/Theke/Mitnahme, Gäste, Service, Zeit in Europe/Luxembourg, Bestell- und
  Bonnummer, Gänge, Positionen mit Modifiern, Hinweisen und Sitzplatz; Allergieblock invertiert oben und an der
  Position; Kennzeichnungen NOTFALL, WIEDERHOLUNG, NACHDRUCK, STORNO, NACHSENDUNG); Einzel-/Sammelbon; Testseite.
  Alle Texte aus den Übersetzungsdateien.
- Wiederholungslogik: steigende Wartezeit, Ersatzdrucker nach 3 Fehlschlägen, Obergrenze, Kennzeichnung bei
  unbekanntem Ausgang.
- `@boho/printing/node`: TCP-Versand mit Statusabfrage und Abschluss-Probe; Drucker-Simulator (Erfolg,
  Zeitüberschreitung, Abbruch, Papier leer, Deckel offen, gedruckt ohne Bestätigung); Kommandozeilenwerkzeug für
  die Testseite an echter Hardware.
- API `GET /printers/:id/test-page`: Vorschau der Testseite; Backoffice: Knopf „Testseite“ je Drucker.
- Tests: 36 Unit-/Simulator-Tests mit Snapshot-Dateien (TST-013, TST-030), darunter Szenario 5
  (Küchenbondrucker ausgeschaltet); 1 API-Integrationstest (TST-046), Matrix erweitert, E2E-Schritt.
- Doku: `docs/operations/printers.md`.

**Modul 2.7 – Bestell-Domäne und Sync-Protokoll** (abgeschlossen)
- `packages/domain/src/order`: Befehle und reiner Zustandsautomat für Bestellungen und Tische: öffnen (Tisch,
  Theke, Mitnahme), Positionen mit Preis-Snapshot, Modifiern, Hinweisen, Sitzplatz, Gang und Menü-Bestandteilen;
  halten, senden, Gang abrufen, Nachdruck; Storno und Retoure mit Grund; Rabatte; Allergiehinweise; Tisch
  wechseln, trennen, zusammenlegen, Positionen verschieben, übergeben, stornieren; Tischstatus frei/belegt/zu
  reinigen. Rechte mit Rollengrenzen und Manager-Freigabe; Küchenbon-Entwürfe je Station (NACHSENDUNG, STORNO,
  NACHDRUCK); Audit-Hinweise.
- `packages/validation`: Zod-Schemas für alle Befehle und den Umschlag; der Compiler prüft, dass Schema und
  Domäne zusammenpassen.
- `packages/offline-sync` (bisher Platzhalter): Eingangsprüfung mit Schemaversion, idempotentes Journal mit
  `locationSeq` und Neuaufbau, Outbox der Geräte, Replikation Bridge → Cloud mit Lücken- und Abweichungserkennung.
- Keine Datenbank-Migration und keine neue API: die Spiegeltabellen der Bestellungen kommen mit Modul 2.9.
- Tests: 28 Domänentests, 5 Schematests, 16 Sync-Tests (TST-047, TST-010, TST-011), darunter Szenario 1
  (Internet fällt aus) und Szenario 7 (zwei Geräte an einem Tisch).
- Doku: `docs/architecture/orders-and-sync.md`.

**Modul 2.12 – Gesamttests und Abnahme** (abgeschlossen)
- Gesamttest Bridge ↔ Cloud (`apps/api/src/bridge-chaos.int.test.ts`, TST-053): echte Bridge gegen echte API
  über eine gestörte Verbindung – Internetausfall im Service, verlorene Anfragen und Antworten, doppelte,
  verspätete und umsortierte Uploads (reproduzierbarer Zufall, `CHAOS_SEED`). Ergebnis: Cloud und Bridge
  stimmen überein, keine Lücken, keine Dubletten, keine Konflikte; geprüft mit 7 Seeds.
- Zielzeiten gemessen (p95): Befehl an der Bridge 3 ms, Küchenbon in der Warteschlange 2 ms, Tipp→Position
  in der Kassen-App 63–110 ms, Seitenwechsel 45–50 ms, Artikelsuche 31 ms (NFR-001…004).
- Touch-Ziele: Test über alle Kassenbildschirme fand 9 zu kleine Schaltflächen (36–44 px); alle auf
  mindestens 48 px vergrößert (NFR-006).
- Kassen-App: Druckerfehler in der Statusleiste („Erreur imprimante : Cuisine“), aktualisiert bei jedem
  Druckereignis (POS-023, PRT-018); Mitarbeiterwechsel per PIN im Browser-Test (POS-017).
- Demo-Bridge: Bons als Textdateien (`DEMO_PRINT_DIR`) und Schalter „Drucker aus“ für den manuellen Test.
- Rückverfolgbarkeit zählt jetzt auch Skripttests (`infrastructure/**/test/*.sh`); CI prüft Phase ≤ 2
  (256 MUST, 0 ohne Nachweis; 3 begründete Ausnahmen ARC-021, OFF-012, SEC-020).
- `pnpm test:acceptance --phase 2`; manueller Abnahmeplan `docs/testing/PHASE2_ACCEPTANCE.md`.
- Rauchtest prüft die ausgelieferte Version der Kassen-App (OPS-008).

**Modul 2.11 – Betrieb der Bridge im Restaurant** (abgeschlossen)
- Bridge: stündliche, geprüfte Sicherung der SQLite-Datei auf einen zweiten Datenträger mit Prüfsumme und
  48 Ständen (BAK-008); Selbstprüfung als `ready` in `/lan/v1/health` (OPS-007); Metriken im
  Prometheus-Format unter `/lan/v1/metrics` mit eigenem Token (MON-004…007); Echtzeitverbindungen werden
  gezählt. Neue Einstellungen `BRIDGE_BACKUP_DIR` (außerhalb von Entwicklung/Test Pflicht),
  `BRIDGE_SNAPSHOT_KEEP`, `BRIDGE_SNAPSHOT_INTERVAL_MINUTES`, `BRIDGE_METRICS_TOKEN`.
- Container-Image `infrastructure/docker/bridge.Dockerfile` mit ausgelieferter Kassen-App und Healthcheck;
  läuft schreibgeschützt ohne Capabilities. In der CI: Bau, Rauchtest, Image-Scan.
- `infrastructure/bridge/install.sh` (Schlüssel, Kopplung, lokale CA und Zertifikat, Konfiguration, Start)
  und `update.sh` (Wartungsfenster, Digest, cosign-Signatur, Sicherung, Selbstprüfung, Rückkehr zur
  Vorversion) mit Tests über Ersatzbefehle (OPS-007, OPS-015).
- Anleitung `docs/operations/bridge-installation.md` inkl. Härtung (SEC-020), Tablets/MDM/Kiosk (SEC-021),
  versionierter Auslieferung der Kassen-App (OPS-008) und Notfall.
- Behoben: K-34, K-38. Neu: K-44 (Signieren wartet auf Hosting), K-45 (Image-Größe), K-46 (Einsammeln der
  Metriken), K-47 (OPS-012 zurückgestellt), K-48 (Datenstand nach fehlgeschlagenem Update).
- Entscheidung DEC-062, Tests TST-052.

**Modul 2.10 – Kassen-App (POS)** (abgeschlossen)
- `apps/pos-web` (bisher nur README): installierbare Web-App mit Vite + React (DEC-061), Tailwind, von der
  Bridge ausgeliefert. Einrichtung per Kopplungscode, PIN-Anmeldung mit automatischer Abmeldung, Tischplan
  nach Bereichen mit Status, Betrag und Tischzeit, Thekenbestellung, Bestellbildschirm mit Kategorien,
  Varianten, Modifiern (Pflicht/Mindest/Höchst), Gängen, Halten, Senden, Gang abrufen, Gästezahl,
  „ausverkauft“-Modus, Storno mit Grund und Manager-Freigabe, Statusleiste (Bridge, Cloud, Warteschlange,
  Uhrabweichung), Sprachen FR/DE/EN.
- Gerätedaten in IndexedDB: Ed25519-Schlüssel (nicht exportierbar) und dauerhafte Warteschlange; vorläufige
  Anzeige mit der Domänenlogik; Uhrabgleich für die Gerätebehauptung; Service Worker nur für die App-Hülle.
- Bridge: `GET /lan/v1/catalog` (ohne PIN-Hashes, Schlüssel, Druckeradressen), `POST /lan/v1/device/pair`
  (Kopplung über die Cloud, 10 Versuche/Minute), Auslieferung der App mit strenger CSP (`BRIDGE_POS_DIR`),
  Uhrzeit in `health`, Rechte mit Einschränkungen bei der PIN-Anmeldung; Demo-Bridge für Tests und
  Vorführung (`pnpm --filter @boho/local-bridge demo`).
- Stammdaten-Schnappschuss: optionaler Block `display` (übersetzte Namen, Kategorien, Bereiche,
  Tischpositionen, Varianten, Modifier); keine Migration.
- Übersetzungen `pos.*` (127 Schlüssel je Sprache); Prüfung fest codierter Texte umfasst `apps/pos-web`.
- Tests: 19 Unit-Tests der App, 5 Bridge-Tests, 3 Browser-Tests (zwei Tablets, Bridge-Ausfall mit Neuladen,
  Storno mit Freigabe, Sprache) (TST-051); API-Test des Schnappschusses erweitert.
- Dokumentation: `docs/architecture/pos-web.md`, `docs/user-guides/kasse.md`; Einschränkungen K-39…K-43.

**Modul 2.9 – Abgleich Bridge ↔ Cloud** (abgeschlossen)
- Migration `20261223000000_sync` (additiv): `master_data_versions`, `domain_events` (append-only per
  Trigger), `sync_cursors`, `sync_conflicts`, `bridge_heartbeats`, `orders` (abgeleitete Bestellsicht);
  neue Spalten mit Standardwert `printers.statusQuery`, `production_stations.locale`. RLS und Rechte wie bisher.
- API `/sync/*`: Stammdaten-Schnappschuss aus der Datenbank (Version steigt nur bei geändertem Inhalt),
  Upload von Journal (lückenlos, jede eventId einmal, Nachspielen mit derselben Domänenlogik), Audit der
  Bridge (eigene Kette, ursprünglicher Zeitpunkt) und „ausverkauft“ (letzter Schreiber nach fachlicher Zeit),
  Lebenszeichen; Backoffice-Endpunkte für Bridge-Übersicht und Konfliktliste mit auditierter Klärung.
  Nur Geräte vom Typ BRIDGE dürfen abgleichen.
- Bridge: `CloudClient` (Anmeldung mit signierter Gerätebehauptung, Token nur im Speicher) und `CloudSync`
  (Lebenszeichen → Stammdaten → Upload bis nichts offen ist; Quittungen dauerhaft; exponentielles Warten nach
  Fehlern; Abweichung hält nur den Journal-Upload an). Cloud-Status und Quittungsstand gehen per WebSocket an
  die Geräte (OFF-004, OFF-010). Außerhalb von Entwicklung/Test ist der Abgleich Pflicht (nur HTTPS).
- `packages/offline-sync`: `receiveBatch` meldet übernommene Einträge (optionaler Rückruf, kompatibel).
  `packages/auth`: `signDeviceAssertion`. `packages/validation`: Schemas für den Abgleich; Station mit
  Bonsprache, Drucker mit Statusabfrage, Stammdaten mit Änderungszeitpunkt von „ausverkauft“.
- Backoffice: Seite „Synchronisation“ (Bridges, Rückstand, Drucker, Uhrabweichung, Konflikte); bei Stationen
  Bonsprache, bei Druckern „Status vor dem Druck abfragen“.
- Tests: 13 API-Integrationstests, 12 Bridge-Tests, Rechte-Matrix und Browser-Test erweitert (TST-049).

**Modul 2.8 – Local Bridge** (abgeschlossen)
- `apps/local-bridge` (bisher nur README): NestJS mit SQLite (`better-sqlite3`, WAL, `synchronous = FULL`),
  versionierte Migrationen, Journal und Audit append-only.
- Geräteanmeldung mit signierter Behauptung, PIN-Anmeldung mit Sperre, Abmeldung nach 60 s Inaktivität,
  Rechte-Schnappschuss mit 72-h-Grenze, Manager-Freigabe per PIN für genau eine Aktion.
- Befehle: Duplikaterkennung auch nach Neustart, fachliche Zeit durch die Bridge, Katalogprüfung (Preis,
  Bereichspreis, Steuerklasse, Station, Verfügbarkeit, Modifier, Tische), Journal + Druckaufträge + Audit in
  einer Transaktion.
- Druck: Route je Station und Bereich, Einzel-/Sammelbon, Bonsprache je Station, persistente Warteschlange,
  Wiederholung, Ersatzdrucker mit Alarm, WIEDERHOLUNG nach unbekanntem Ausgang oder Absturz, Testseite,
  Druckstatus und -protokoll.
- LAN-Schnittstelle `/lan/v1` mit WebSocket, Security-Headern, Größenlimit; TLS-Pflicht außerhalb von
  Entwicklung/Test; „ausverkauft“ in unter 1 s auf allen Geräten.
- `packages/validation`: Stammdaten-Schnappschuss für die Bridge. `packages/auth`: Zielgruppe der
  Gerätebehauptung wählbar (Standard unverändert). `packages/domain`: offene Artikel dürfen auf eine
  Katalogvorlage verweisen. `packages/test-utils`: Einstieg `./device`.
- Tests: 31 (TST-048), Abdeckung Bridge 97 % Zeilen / 89 % Zweige. Doku: `docs/architecture/local-bridge.md`.
- Container-Images von API und Backoffice: Build-Skript von `better-sqlite3` wird dort übersprungen (nur die
  Bridge braucht es); ohne diese Änderung scheiterte der Image-Build am fehlenden Python.

## 2026-12-19 – Phase 1: Fundament

Nur Phase 1; keine Funktionen späterer Phasen. Alle Daten fiktiv (Testrestaurant „Bistro Démo“).

**Repository und Werkzeuge**
- Monorepo mit pnpm 10 und Turborepo; TypeScript strict; ESLint; Vitest; Playwright.
- Apps: `api` (NestJS), `admin-web` (Next.js 16, Tailwind 4); Platzhalter `pos-app`, `reservation-web`,
  `kitchen-display`, `local-bridge` (nur README).
- Pakete: `domain`, `permissions`, `auth`, `validation`, `translations`, `integrations`, `database`,
  `shared-types`, `test-utils`; Platzhalter `ui`, `tax-engine`, `pricing-engine`, `receipt-engine`,
  `printing`, `offline-sync`.

**Lokale Umgebung**
- `docker-compose.yml`: PostgreSQL 16, Redis 7 (Passwort), Profil `app` mit Migration, API, Worker, Backoffice.
- `pnpm setup:env` erzeugt `.env` mit Zufallsgeheimnissen; `.env.example` ohne Werte.
- Dockerfiles für API/Worker und Backoffice (Nicht-root).

**Datenbank (Prisma 7)**
- Mandanten, Standorte, Benutzer, Mitgliedschaften, Mitarbeiter, Rollen, Permissions, Rollenzuweisungen,
  Geräte, Kopplungscodes, Sitzungen, Wiederherstellungscodes, Reset-Tokens, Audit-Log, Einstellungen.
- Vier Datenbankrollen (Eigentümer, Anwendung, System, Berichte); Row-Level-Security; append-only-Trigger;
  zusammengesetzte Fremdschlüssel gegen mandantenübergreifende Bezüge; transaktionale Migrationen.
- Seed für zwei fiktive Mandanten.

**Authentifizierung und Rechte**
- Argon2id, Passwortrichtlinie, Kontosperre mit steigender Dauer, Rate Limiting (Redis).
- Access Token 15 min in HttpOnly-Cookie, rotierende Refresh Tokens mit Wiederverwendungserkennung, CSRF-Schutz.
- TOTP-2FA (Pflicht für OWNER/MANAGER/SUPER_ADMIN), Wiederherstellungscodes, Passwort-Reset.
- Gerätekopplung (Ed25519), Gerätewiderruf, Mitarbeiter-PIN auf gekoppelten Geräten.
- 56 Permissions im Katalog, 9 Rollenvorlagen, eigene Rollen, Schutz gegen Rechteausweitung,
  Sitzungsende nach Rechteänderung.
- Audit-Log mit Hash-Kette je Mandant, tägliche Integritätsprüfung im Worker.

**API**
- 44 Endpunkte unter `/api/v1`, OpenAPI 3.1 aus dem Code (`docs/api/openapi.json`).
- Einheitliches Fehlerformat (nur Codes), Korrelations-ID, Security-Header, redigierte JSON-Logs.

**Backoffice**
- Anmeldung inkl. 2FA-Einrichtung und Mandantenauswahl, Übersicht, Benutzer (Entsperren), Rollen,
  Audit-Log mit Integritätsprüfung, Sitzungen; FR/DE/EN; Nonce-CSP.

**Betrieb und Qualität**
- Backup (`pg_dump` + age, Prüfsumme, Aufbewahrung) und automatisierter Wiederherstellungstest.
- CI (GitHub Actions): Lint, Typprüfung, Übersetzungsprüfung, Unit-, Integrations- und E2E-Tests,
  Rückverfolgbarkeit, OpenAPI-Abgleich, Lizenzen, `pnpm audit`, Secret-Scan, Container-Build und -Scan.
- `pnpm test:acceptance --phase 1`; Rückverfolgbarkeitsmatrix `docs/testing/traceability.md`.

**Dokumentation**
- `docs/operations/LOCAL_SETUP.md`, `docs/security/asvs-checklist.md`, `docs/security/public-endpoints.md`,
  `docs/compliance/licenses.md`, `docs/compliance/dependency-review.md`, `docs/KNOWN_ISSUES.md`,
  `docs/testing/PHASE1_ACCEPTANCE.md`, `docs/testing/PHASE1_TEST_RESULTS.md`.
- `DECISION_LOG.md`: DEC-041…051; `DATABASE_MODEL.md` §6: Umsetzungsstand und Abweichungen.

## 2026-12-19 – Phase 0: Prüfung und Spezifikationsdokumente

- Prüfbericht `docs/REVIEW_PHASE0.md`: 13 Widersprüche, 26 fehlende Funktionen,
  14 Vereinfachungen.
- 15 Spezifikationsdokumente unter `docs/` mit eindeutigen Anforderungs-IDs und
  Priorität (MUST/SHOULD/COULD/OUT_OF_SCOPE).
- Phasenfolge angepasst (Anzahlungen/Online-Shop → Phase 4, Produktionsplanung → Phase 6).
- `docs/phase-0/` als Verlauf gekennzeichnet.
- Kein Anwendungscode.

## 2026-12-19 – Phase 0 (Entwurf)

- Phase-0-Unterlagen erstellt: Verständnis, offene Fragen, Funktionsmatrix,
  Architektur, Datenflüsse, vorläufiges Datenmodell, externe Anbieter,
  Risikoanalyse, Phasen mit Abnahmekriterien, Komplexitätsschätzung,
  Entscheidungsliste.
- Kein Programmcode. Wartet auf Freigabe durch den Betreiber.
