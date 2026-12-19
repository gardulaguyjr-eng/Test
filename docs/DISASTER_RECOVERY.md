# BOHO OS – Backup und Wiederherstellung

Stand: 2026-12-19 · Status: **Entwurf** · Ein Backup gilt erst als funktionsfähig, wenn
seine Wiederherstellung getestet wurde.

## 1. Ziele (Vorschlag, DEC-019)

| Kennzahl | Ziel Cloud | Ziel Restaurantbetrieb |
|---|---|---|
| RPO (max. Datenverlust) | 15 Minuten | 0 (Bridge + Geräte-Outbox halten alles bis zur Cloud-Quittung) |
| RTO (max. Ausfallzeit) | 4 Stunden | 30 Minuten bei Bridge-Ausfall (Ersatz-Bridge), 0 bei Internet-Ausfall |

## 2. Backup (BAK)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| BAK-001 | MUST | Tägliches vollständiges Backup der PostgreSQL-Datenbank. | 1 |
| BAK-002 | MUST | Kontinuierliche Archivierung der Transaktionslogs (WAL) für Wiederherstellung auf einen Zeitpunkt (≤ 15 min). | 1 |
| BAK-003 | MUST | Verschlüsselung vor dem Hochladen; Schlüssel getrennt von Backups und Produktionszugang aufbewahrt (inkl. Offline-Kopie beim Owner). | 1 |
| BAK-004 | MUST | Speicherung bei einem anderen Anbieter/Ort als die Produktion; Schutz gegen Löschen/Überschreiben (Object Lock/unveränderliche Aufbewahrung). | 1 |
| BAK-005 | MUST | Definierte Aufbewahrung (Vorschlag: täglich 35 Tage, monatlich 12 Monate, jährlich nach Q-LEG-06); Abgleich mit Datenschutz (DR-006). | 1 |
| BAK-006 | MUST | Automatische Integritätsprüfung jedes Backups (Prüfsumme, Lesbarkeit). | 1 |
| BAK-007 | MUST | Automatisierter Wiederherstellungstest mindestens wöchentlich in eine isolierte Umgebung mit Plausibilitätsprüfung (Anzahl Belege, letzte Belegnummer, Ledger-Summen). | 1 |
| BAK-008 | SHOULD | Bridge: stündlicher lokaler SQLite-Snapshot auf zweitem Datenträger bzw. Ersatz-Bridge. | 2 |
| BAK-009 | MUST | Objektspeicher (PDFs, Exporte): Versionierung und Kopie an den Backup-Ort. | 3 |
| BAK-010 | MUST | Export aller Geschäftsdaten eines Mandanten in offenen Formaten (CSV/JSON + PDFs), auditiert. | 8 |
| BAK-011 | MUST | Alarm bei fehlgeschlagenem Backup, fehlgeschlagener Integritätsprüfung oder Restore-Test (MON-010, NOT-010). | 1 |
| BAK-012 | MUST | Zusätzliches Backup unmittelbar vor jeder Produktionsmigration (OPS-004). | 1 |

## 3. Wiederherstellung (DR)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| DR-001 | MUST | RTO/RPO nach §1 sind festgelegt, dokumentiert und werden in Übungen gemessen. | 1/8 |
| DR-002 | MUST | Notfallanleitungen (Runbooks) für alle Szenarien in §4 unter `docs/operations/runbooks/`. | 8 |
| DR-003 | MUST | Gedrucktes Notfallhandbuch im Restaurant (Internet aus, Bridge aus, Drucker aus, Kartenzahlung aus) in DE und FR. | 7 |
| DR-004 | SHOULD | Notfallübung zweimal jährlich, Ergebnis protokolliert. | 9 |
| DR-005 | MUST | Vollständige Wiederherstellung auf einem neuen Server nach Anleitung durch eine zweite Person; Zeit gemessen (Szenario 13). | 8 |
| DR-006 | MUST | Nach einer Wiederherstellung aus älterem Backup werden alle seitdem ausgeführten Anonymisierungen/Löschungen aus dem `ErasureRecord` erneut angewendet. | 4 |
| DR-007 | MUST | Nach einer Wiederherstellung der Cloud gleichen die Bridges ihre Journale ab: Ereignisse, die die Cloud nicht mehr kennt, werden erneut übertragen (Idempotenz macht das sicher). | 7 |
| DR-008 | MUST | Nach einer Wiederherstellung prüft ein Skript Belegnummern auf Lücken/Doppelungen und Ledger-Salden auf Konsistenz, bevor der Betrieb freigegeben wird. | 8 |

## 4. Szenarien

| Szenario | Auswirkung | Vorgehen (Kurzfassung) |
|---|---|---|
| Internet im Restaurant aus | Karte, Online-Reservierungs-Sync, E-Mail eingeschränkt | Weiterarbeiten (M1); Karte manuell am eigenständigen Terminal falls Mobilfunk (PAY-016) oder bar; nach Rückkehr Sync prüfen |
| Bridge defekt | LAN-Koordination fällt aus | Notfallablauf (OFF-015); Ersatz-Bridge anschließen, koppeln, Zustand aus Cloud + Geräte-Outboxen (OFF-016) |
| Drucker defekt | Bons einer Station | automatische Umleitung auf Ersatzdrucker (PRT-005); KDS falls vorhanden |
| Zahlungsanbieter gestört | keine integrierte Kartenzahlung | Karte manuell (PAY-016), Abgleich am Folgetag |
| Cloud-Ausfall (Anbieter) | Backoffice, Widget, Online-Zahlung aus; Restaurant läuft über Bridge | Statusseite/Info an Gäste; Wiederherstellung oder Umzug nach Runbook; danach DR-007 |
| Datenbank beschädigt/fehlerhafte Migration | Cloud-Dienste gestoppt | Wiederherstellung auf Zeitpunkt vor dem Fehler (BAK-002), DR-006, DR-007, DR-008 |
| Kontoübernahme/Ransomware | Daten gefährdet | Zugänge sperren, Geräte widerrufen, unveränderliche Backups (BAK-004), Wiederherstellung auf neue Infrastruktur, Prüfung Meldepflicht (SEC-023) |
| Datenschutzverletzung | Meldepflicht möglich | Vorgehen nach SEC-023 |
