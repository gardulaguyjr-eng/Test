# BOHO OS – Zahlungsstrategie, Gutscheine, Anzahlungen

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe** · Anbieter noch nicht gewählt (Q-PAY-01)

## 1. Grundsätze

1. **Keine Kartendaten** in BOHO OS: keine Kartennummer, kein Ablaufdatum, kein
   Prüfwert – weder gespeichert noch durch unsere Server oder Geräte geleitet.
2. Karten werden nur am Terminal des Zahlungsanbieters oder auf dessen gehosteter
   Zahlungsseite bzw. in dessen eingebettetem Zahlungsfeld (iframe des Anbieters) erfasst.
3. BOHO OS speichert nur: Anbieter-Referenzen, Status, Beträge und – falls der Anbieter
   es liefert und DEC-018 zustimmt – Kartenmarke und letzte 4 Ziffern.
4. Jede Zahlungsanfrage ist idempotent; ein unklarer Ausgang wird **abgefragt, nie
   neu belastet**.

## 2. Zahlungen (PAY)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| PAY-001 | MUST | Keine Kartendaten in BOHO OS (Grundsatz 1–3); die API lehnt Felder, die wie Kartendaten aussehen, ab und protokolliert den Versuch ohne Inhalt. | 3 |
| PAY-002 | MUST | Schnittstelle `PaymentProvider` mit `createPayment`, `getPaymentStatus`, `cancelPayment`, `refundPayment`, `capturePayment`, `createPreauthorization`, `releasePreauthorization`, zusätzlich `verifyWebhook` und `getCapabilities` (z. B. Trinkgeld am Terminal, Offline-Autorisierung, Vorautorisierung). | 1/3 |
| PAY-003 | MUST | Simulator-Anbieter für Tests: Erfolg, Ablehnung, Verzögerung, verlorene Antwort, doppelter/vertauschter Webhook, Teilerstattung. | 1/3 |
| PAY-004 | MUST | Zahlungsarten: Bargeld, Bankkarte (integriert), Bankkarte manuell (Notfall, PAY-016), Gutschein, Anzahlung, Überweisung, externe Zahlung; Kombination mehrerer Arten auf einem Beleg. | 3 |
| PAY-005 | MUST | Zustandsautomat: `CREATED → PENDING → SUCCEEDED | FAILED | CANCELLED`; `SUCCEEDED → PARTIALLY_REFUNDED | REFUNDED`; `UNKNOWN` bei unklarem Ausgang. Jeder Wechsel wird mit Quelle (POS, Webhook, Abfrage, manuell) gespeichert. | 3 |
| PAY-006 | MUST | Idempotenzschlüssel je Zahlungsversuch, an den Anbieter weitergereicht. Doppelter Tipp auf „Bezahlen“ erzeugt keinen zweiten Versuch. | 3 |
| PAY-007 | MUST | Bei `UNKNOWN` fragt das System den Status beim Anbieter ab (automatisch mit Wiederholung). Ein neuer Versuch für denselben Betrag ist erst möglich, wenn der vorherige definitiv `FAILED`/`CANCELLED` ist. | 3 |
| PAY-008 | MUST | Webhooks: Signaturprüfung, Deduplizierung über Anbieter-Ereignis-ID, Verarbeitung unabhängig von der Reihenfolge (Status nur vorwärts). | 3 |
| PAY-009 | MUST | Teilzahlungen und Restbetrag je Beleg; ein Beleg ist bezahlt, wenn die Summe erfolgreicher Zahlungen den Betrag deckt. | 3 |
| PAY-010 | MUST | Trinkgeld am POS oder (falls unterstützt) am Terminal; getrennt gespeichert, dem Mitarbeiter zugeordnet, nicht Teil des Umsatzes (vorbehaltlich Q-LEG-08). | 3 |
| PAY-011 | MUST | Rückerstattung: auf Karte nur über den Anbieter mit Bezug zur Originalzahlung; bar nur mit `payment.refund`; Teil- und Vollerstattung; immer mit Gutschrift (INV-010/011). | 3 |
| PAY-012 | MUST | Täglicher Abgleich Anbieter-Transaktionen ↔ BOHO-OS-Zahlungen; Abweichungen werden gemeldet (NOT-010). | 3 |
| PAY-013 | COULD | Abgleich von Auszahlungen und Gebühren des Anbieters. | 8 |
| PAY-014 | MUST | Terminal-Zuordnung je Kasse/Gerät im Backoffice. | 3 |
| PAY-015 | MUST | Integrierte Kartenzahlung braucht Internet; offline wird der Kartenknopf deaktiviert und der Grund angezeigt (OFF-012). | 3 |
| PAY-016 | MUST | Notfall „Karte manuell“: Betrag wird am eigenständigen Terminal eingegeben, im POS als `CARD_MANUAL` mit Terminal-Belegnummer erfasst, nur mit Berechtigung, im Abgleich besonders markiert. | 3 |
| PAY-017 | MUST | Online-Zahlungen (Anzahlung, Gutschein) nur über Hosted Checkout oder eingebettete Felder des Anbieters (PCI DSS SAQ A); keine Kartenfelder in unseren Seiten. | 4 |
| PAY-018 | MUST | Kreditkartengarantie nur über tokenisierte Zahlungsmethode oder Vorautorisierung beim Anbieter; BOHO OS speichert nur die Token-Referenz (DEC-010). | 4 |
| PAY-019 | MUST | No-show-Gebühr nur, wenn der Gast vorher den versionierten Bedingungstext ausdrücklich bestätigt hat; Belastung nur durch berechtigte Person mit Audit. | 4 |
| PAY-020 | MUST | Beträge als Ganzzahl in Cent, Währung EUR je Mandant. | 3 |
| PAY-021 | MUST | Zahlungsstatus am POS klar sichtbar (wartet, erfolgreich, abgelehnt, unklar – wird geprüft). | 3 |
| PAY-022 | SHOULD | Weitere lokale Zahlungsmittel (z. B. Payconiq, Essensgutscheine) je nach Q-PAY-03, entweder über den Anbieter oder als `EXTERNAL`. | 3 |
| PAY-023 | MUST | Anbieter je Mandant konfigurierbar; Zugangsdaten nur im Secret-Store; getrennte Konten für Sandbox (staging) und Live (production). | 3 |
| PAY-024 | MUST | Anfragen und Antworten des Anbieters werden nur redigiert gespeichert. | 3 |
| PAY-025 | OUT_OF_SCOPE | Eigene Kartenakzeptanz, manuelle Kartennummer-Eingabe durch Personal (MOTO) in BOHO OS, Speicherung von Karten. | – |

## 3. Ablauf Kartenzahlung am Tisch

```mermaid
sequenceDiagram
  autonumber
  participant P as POS
  participant B as Bridge
  participant C as Cloud
  participant S as Zahlungsanbieter
  participant T as Terminal
  P->>B: payment.create (idempotencyKey K, Betrag, Beleg)
  B->>C: weiterleiten
  C->>S: createPayment(K)
  S->>T: Betrag anzeigen
  T-->>S: Autorisierung
  S-->>C: Webhook (ggf. mehrfach)
  C-->>B: SUCCEEDED
  B-->>P: bezahlt
  Note over P,S: Antwort verloren → Status UNKNOWN → getPaymentStatus(K)<br/>Doppelter Tipp → gleicher K → gleiche Zahlung
```

Die Rechnungsnummer wird von der Bridge **beim Abschluss** des Belegs vergeben, nicht
beim Start der Zahlung. Ein Beleg wird erst abgeschlossen, wenn alle Zahlungen
erfolgreich oder bewusst storniert sind.

## 4. Kritische Szenarien

| Szenario | Erwartetes Verhalten | Test |
|---|---|---|
| Doppelter Tipp auf „Bezahlen“ | eine Zahlung | TST-020 |
| Anbieter antwortet verspätet | Status `PENDING`, POS wartet mit Fortschritt, kein zweiter Versuch | TST-021 |
| Zahlung erfolgreich, Gerät ohne Antwort | Status `UNKNOWN` → Abfrage → `SUCCEEDED`; Beleg wird abgeschlossen | TST-022 |
| Webhook mehrfach | einmal verarbeitet | TST-023 |
| Tisch während Teilzahlung verschoben | Zahlungen bleiben an der Bestellung | TST-024 |

## 5. Gutscheine (VOU)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| VOU-001 | MUST | Eindeutiger Code mit hoher Entropie (mindestens 12 Zeichen aus einem Alphabet ohne verwechselbare Zeichen, mit Prüfziffer); optionaler QR-Code. | 3 |
| VOU-002 | MUST | Typen: fester Wert, frei wählbarer Wert (Mindest-/Höchstbetrag konfigurierbar). | 3 |
| VOU-003 | MUST | Verkauf im Restaurant über den POS (Sonderartikel, CAT-017). | 3 |
| VOU-004 | MUST | Verkauf online über `reservation-web` mit Zahlung beim Anbieter (PAY-017). | 4 |
| VOU-005 | MUST | Gültigkeitsdatum je Gutschein (Standard aus Konfiguration, Q-LEG-09); abgeleiteter Status: aktiv, eingelöst, abgelaufen, storniert, gesperrt. | 3 |
| VOU-006 | MUST | Jede Wertänderung ist ein eigener Ledger-Eintrag; der Restwert ist die Summe der Einträge; kein überschreibbarer Saldo. | 3 |
| VOU-007 | MUST | Teil- und Volleinlösung als Zahlungsart auf einem Beleg. | 3 |
| VOU-008 | MUST | Stornierung eines Verkaufs über Ledger-Eintrag und Gutschrift des Verkaufsbelegs. | 3 |
| VOU-009 | MUST | Verlängerung nur mit `voucher.extend`, mit Grund und Audit. | 3 |
| VOU-010 | MUST | Rückerstattung nach konfigurierter Regel (Q-LEG-09). | 3 |
| VOU-011 | SHOULD | Übertragung (Empfänger ändern) nur nach definierter Regel. | 4 |
| VOU-012 | MUST | PDF-Gutschein nach Vorlage (Logo, Wert, Code, QR, Gültigkeit, Nachricht), E-Mail-Versand an Käufer und/oder Empfänger. | 3/4 |
| VOU-013 | MUST | Käufer, Empfänger und persönliche Nachricht speicherbar. | 3 |
| VOU-014 | MUST | Missbrauchsschutz: Rate Limit und Sperre bei Fehlversuchen, keine Saldoauskunft ohne vollständigen Code, Audit jeder Prüfung im Backoffice (SEC-022). | 3 |
| VOU-015 | MUST | Bericht Gutscheinverbindlichkeit (offener Gesamtwert) zu einem beliebigen Stichtag, reproduzierbar. | 3 |
| VOU-016 | MUST | Import bestehender Gutscheine mit Original-Code als `IMPORT`-Eintrag (MIG-005). | 3 |
| VOU-017 | SHOULD | Einlösung bei Internetausfall nur, wenn DEC-016 es erlaubt: gegen einen Bridge-Cache, mit Betragslimit, Markierung und Nachprüfung beim Sync. Standard: **nicht erlaubt**. | 7 |
| VOU-018 | MUST | Einlösung ist idempotent (gleicher Schlüssel → eine Buchung). | 3 |
| VOU-019 | MUST | Steuerliche Behandlung je Gutscheinart (Einzweck/Mehrzweck) konfigurierbar (TAX-008, Q-LEG-03). | 3 |
| VOU-020 | COULD | Zeitversetzter Versand an den Empfänger (z. B. zum Geburtstag). | 4 |

## 6. Ablauf Online-Gutscheinkauf

1. Gast wählt Wert, Empfänger, Nachricht in `reservation-web`.
2. Cloud legt einen Kaufvorgang an und erzeugt einen Hosted Checkout (Idempotenzschlüssel).
3. Webhook „erfolgreich“ → Cloud erstellt Beleg aus dem Cloud-Nummernkreis (INV-005),
   Gutschein + `ISSUE`-Eintrag, PDF, E-Mail.
4. Bricht der Gast ab oder schlägt die Zahlung fehl, entsteht weder Beleg noch Gutschein.

## 7. Anzahlungen (DEP)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| DEP-001 | MUST | Regeln nach Personenzahl, Wochentag/Datum, Service, Experience; Betrag fest, pro Person oder volle Vorauszahlung; Regeln mit Priorität. | 4 |
| DEP-002 | MUST | Zahlungsfrist; bei Ablauf konfigurierbar: Erinnerung, Freigabe der Reservierung oder Weiterleitung an den Host. | 4 |
| DEP-003 | MUST | Eindeutige Zahlungsreferenz je Anzahlung. | 3 |
| DEP-004 | MUST | Automatische Zuordnung über Anbieter-Webhook; manuelle Zuordnung bei Überweisung durch Berechtigte. | 4 |
| DEP-005 | MUST | Verrechnung mit der Rechnung als Zahlungsart `DEPOSIT` (auch teilweise). | 3 |
| DEP-006 | MUST | Teil- und Vollerstattung über den Anbieter bzw. bar, mit Gutschrift/Beleg. | 3 |
| DEP-007 | MUST | Verfall und No-show-Gebühr nach versionierter, dem Gast angezeigter Regel. | 4 |
| DEP-008 | MUST | Ledger je Anzahlung; Stand ist Summe der Einträge. | 3 |
| DEP-009 | MUST | Jede Änderung auditiert. | 3 |
| DEP-010 | MUST | Anzahlungen für Gruppen/Events. | 5 |
| DEP-011 | MUST | Bericht offene Anzahlungen zu einem Stichtag. | 3 |
| DEP-012 | MUST | Stornierungsbedingungen versioniert, dem Gast vor Zahlung angezeigt und in der Reservierung gespeichert. | 4 |
| DEP-013 | MUST | Steuerliche Behandlung von Anzahlungen konfigurierbar (Q-LEG-03). | 3 |

## 8. Auswahlkriterien Zahlungsanbieter

Pflicht: Verfügbarkeit für Händler in Luxemburg; Terminal-API (Cloud, optional LAN)
mit Idempotenz; Online-Zahlung mit Hosted Checkout; Webhooks mit Signatur; Sandbox;
Teil-/Vollerstattung; Vorautorisierung/Tokenisierung; Trinkgeld; Auftragsverarbeitungs-
vertrag; Dokumentation. Wünschenswert: ein Anbieter für Terminal und Online,
Abrechnungsberichte per API, Offline-Autorisierung am Terminal.
Kandidaten (zu prüfen, keine Festlegung): bestehender Anbieter (Q-PAY-01), Adyen,
Stripe, Worldline, SumUp, CCV.
