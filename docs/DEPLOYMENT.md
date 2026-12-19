# BOHO OS – Deployment, Betrieb und Monitoring

Stand: 2026-12-19 · Status: **Entwurf** · Hosting-Anbieter noch offen (Q-TEC-02)

## 1. Umgebungen

| Umgebung | Zweck | Daten | Zahlungsanbieter | Zugriff |
|---|---|---|---|---|
| local | Entwicklung (Docker Compose) | synthetisch | Simulator | Entwickler |
| ci | automatisierte Tests | je Lauf neu erzeugt | Simulator | CI |
| staging | Abnahme, Schulung, Sandbox-Tests | synthetisch | Sandbox | Betreiber, Entwickler |
| production | Betrieb | echt | Live | eingeschränkt, auditiert |

## 2. Anforderungen (OPS)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| OPS-001 | MUST | Strikte Trennung der Umgebungen: eigene Datenbanken, eigene Secrets, eigene Domains, eigene Anbieterkonten; keine Produktionsdaten außerhalb von Produktion. | 1 |
| OPS-002 | MUST | Reproduzierbares Deployment aus in CI gebauten, versionierten Container-Images; Infrastruktur als Code im Ordner `infrastructure/deployment` (Werkzeug nach Hosting-Wahl). | 1 |
| OPS-003 | MUST | CI-Pipeline: Installieren → Lint/Typprüfung → Unit → Integration → E2E-Kern → Sicherheits-Scans → Lizenzprüfung → Build → Rückverfolgbarkeitsmatrix. | 1 |
| OPS-004 | MUST | Migrationen in Produktion nur nach erfolgreichem, geprüftem Backup; Expand/Contract für Änderungen an bestehenden Spalten; keine irreversible Migration ohne Freigabe und Backup. | 1 |
| OPS-005 | MUST | Produktions-Deployment nur mit manueller Freigabe des Betreibers (geschützte GitHub-Umgebung); Staging wird automatisch aus dem Hauptzweig aktualisiert. | 1 |
| OPS-006 | MUST | Dokumentierter Rollback: vorheriges Image erneut ausrollen; Datenbankänderungen sind abwärtskompatibel zur Vorversion (Expand/Contract). | 1 |
| OPS-007 | MUST | Bridge-Updates: signierte Pakete, Auslieferung nur in konfiguriertem Wartungsfenster außerhalb des Service, Selbstprüfung nach Start, automatische Rückkehr zur Vorversion bei Fehlschlag. | 2 |
| OPS-008 | MUST | POS-Verteilung nach DEC-002 (React Native: interne Verteilung über App-Store-Business-Kanäle/MDM; PWA: versionierte Auslieferung über die Bridge). | 2 |
| OPS-009 | MUST | Versionierung nach SemVer; CHANGELOG je Release; Release-Notizen in Deutsch und Französisch für Betreiber. | 1 |
| OPS-010 | MUST | Secrets nur im Secret-Store der Plattform bzw. GitHub-Environments; Rotation dokumentiert. | 1 |
| OPS-011 | MUST | Seeds und Demo-Daten nur synthetisch. | 1 |
| OPS-012 | SHOULD | Feature-Flags je Mandant für schrittweise Freischaltung (z. B. Parallelbetrieb). | 2 |
| OPS-013 | SHOULD | Deployment der Cloud-Dienste ohne Unterbrechung (Rolling/Blue-Green). | 8 |
| OPS-014 | MUST | Installations- und Entwicklungsanleitung (`docs/operations/`) ermöglicht einer neuen Person den lokalen Start in < 30 Minuten. | 1 |
| OPS-015 | MUST | Bridge-Installation über dokumentiertes Image/Skript; Kopplung an Standort per Kopplungscode (AUTH-011). | 2 |

## 3. Monitoring (MON)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| MON-001 | MUST | Verfügbarkeit von API, admin-web, reservation-web (externe Prüfung, minütlich). | 1 |
| MON-002 | MUST | Datenbank: Erreichbarkeit, Verbindungen, Replikations-/WAL-Archivstatus, Speicher. | 1 |
| MON-003 | MUST | Redis und Job-Queues: Erreichbarkeit, Warteschlangenlänge, fehlgeschlagene Jobs, Alter des ältesten Jobs. | 1 |
| MON-004 | MUST | WebSocket-Verbindungen (Anzahl, Abbrüche). | 2 |
| MON-005 | MUST | Bridge-Heartbeat je Standort; Alarm, wenn > 5 Minuten ohne Meldung während der Öffnungszeiten. | 2 |
| MON-006 | MUST | Druckwarteschlange je Standort: fehlgeschlagene Jobs, Länge, Druckerstatus. | 2 |
| MON-007 | MUST | Synchronisation: Rückstand (Ereignisse, Alter), Ablehnungen, offene Konflikte. | 2 |
| MON-008 | MUST | Zahlungen: Fehlerquote, `UNKNOWN`-Zahlungen älter als 10 Minuten, Abweichungen im Tagesabgleich. | 3 |
| MON-009 | MUST | E-Mail-/SMS-Zustellfehler und Bounce-Quote. | 4 |
| MON-010 | MUST | Speicherplatz (Cloud, Bridge), Backup-Status (letzter Erfolg, letzter Restore-Test), ungewöhnliche Fehlerraten (Sentry). | 1 |
| MON-011 | MUST | Alarmierung kritischer Fehler an Owner und diensthabenden Manager (Kanäle nach Q-TEC-06); Stufen: kritisch (sofort), warnend (gesammelt), Info. | 1 |
| MON-012 | MUST | Logs zentral, strukturiert, redigiert (SEC-012); Aufbewahrung 30 Tage Standard, Audit separat. | 1 |
| MON-013 | SHOULD | Dashboard mit Kernmetriken je Umgebung. | 2 |
| MON-014 | MUST | Kein Monitoring-Werkzeug erhält Gesundheitsdaten oder unmaskierte Kontaktdaten (PRV-016). | 1 |

## 4. Bridge-Hardware im Restaurant (Vorschlag, zu bestätigen)

| Komponente | Anforderung |
|---|---|
| Mini-PC | lüfterlos, SSD, ≥ 8 GB RAM, Linux LTS, Festplattenverschlüsselung |
| USV | ≥ 15 Minuten Überbrückung, Signal für geordnetes Herunterfahren |
| Netzwerk | kabelgebunden im Betriebs-VLAN, feste Adresse |
| Ersatzgerät | vorbereitete zweite Bridge (Cold Standby, OFF-016) |
| Internet | optional LTE-Backup-Router (empfohlen wegen Kartenzahlung) |

## 5. Release-Ablauf

1. Pull Request mit IDs → CI grün → Review.
2. Merge → automatisches Deployment nach Staging → Abnahmetests.
3. Freigabe durch Betreiber → Backup → Migration → Deployment Produktion.
4. Bridge-Update im nächsten Wartungsfenster.
5. Beobachtung (Fehlerraten, Sync-Rückstand) 24 h; bei Problemen Rollback (OPS-006).
