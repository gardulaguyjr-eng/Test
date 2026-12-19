# BOHO OS – Roadmap

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe** · Änderungen gegenüber der
ursprünglichen Phasenliste: siehe REVIEW_PHASE0.md (W-01 bis W-03) und DECISION_LOG.md.

## 1. Allgemeine Abnahmebedingungen (gilt für jede Phase)

1. Alle MUST-Anforderungen der Phase sind umgesetzt und haben Tests mit ihren IDs (TST-001/002).
2. CI grün: Unit, Integration, API, E2E (soweit zutreffend), Sicherheits- und Lizenzprüfung.
3. Berechtigungstests inkl. Fremdmandant für jeden neuen Endpunkt (TST-006).
4. Migrationen getestet (TST-008); keine fest codierten Texte (TST-019).
5. Audit-Einträge für alle neuen sicherheits-/finanzrelevanten Aktionen geprüft.
6. Dokumentation, CHANGELOG, Lizenzliste, Rückverfolgbarkeitsmatrix aktuell.
7. Demo in Staging und **schriftliche Freigabe** durch den Betreiber.

## 2. Phasen

### Phase 0 – Analyse ✅ (dieses Dokumentenpaket)

Abnahme: Freigabe der Dokumente; Blocker für Phase 1 beantwortet (OPEN_QUESTIONS.md).

### Phase 1 – Fundament

| Inhalt | Anforderungen |
|---|---|
| Monorepo, CI/CD, Docker-Entwicklungsumgebung | ARC-001…005, ARC-013 (admin-web), ARC-016…020, ARC-022, OPS-001…006, OPS-009…011, OPS-014 |
| Kernmodell + Migrationen | DB-001…015, TEN-001…005 |
| Auth, Sitzungen, 2FA, Geräte, PIN | AUTH-001…013, AUTH-015, AUTH-017, AUTH-018 |
| Rollen und Permissions, Tenant-Isolation | PERM-001…004, PERM-006, PERM-008…010, SEC-024 |
| Audit-Log | AUD-001…004, AUD-007, AUD-009 |
| Sicherheitsgrundlagen | SEC-001, 002, 004…009, 012…014, 017, 025 |
| Übersetzungsgerüst, Backoffice-Grundgerüst | I18N-001, 003, 005, 006, GEN-001…004, GEN-006, STF-001/002, NFR-013 |
| Monitoring- und Backup-Grundlage | MON-001…003, 010…012, 014, NOT-010 (technische Alarme), BAK-001…007, 011, 012, DR-001 |
| Provider-Schnittstellen + Simulatoren (leer) | ARC-014, PAY-002/003 |
| Teststrategie umgesetzt | TST-001…008, 015, 017, 019, 050 |

Abnahmekriterien:
1. Frischer Checkout: `pnpm install && pnpm test` grün; `docker compose up` startet API, DB, Redis, admin-web.
2. Login mit 2FA-Pflicht für OWNER/MANAGER; Sperre nach Fehlversuchen; Refresh-Token-Wiederverwendung widerruft die Familie.
3. Gerät koppeln und widerrufen; widerrufenes Gerät erhält 401.
4. Jede Permission hat positive und negative API-Tests; Fremdmandant scheitert in App-Schicht und per RLS.
5. UPDATE/DELETE auf AuditLog scheitert mit Anwendungsrolle.
6. Backup verschlüsselt an getrenntem Ort, automatisch in leere Instanz wiederhergestellt.
7. Fehlerhafte Migration bricht ohne Teilzustand ab.
8. Kein Secret im Repository (Scan grün).

### Phase 2 – Artikel, Tische, POS, Bridge, Küchenbons, Druck

| Inhalt | Anforderungen |
|---|---|
| Katalog, Preise, Steuerklassen | CAT-001…016, CAT-018/019, TAX-001…003, TAX-005, I18N-004, GEN-007/008 |
| Tischplan | TBL-001…007, TBL-010 |
| POS-Bestellung | POS-001, 003…020, 022, 023 |
| Bridge, Offline-Grundlage | ARC-006…011, ARC-021, OFF-001…008, 010, 011 (Bestellteil), 017, 019…024, 026, AUTH-014, AUTH-016, PERM-005, PERM-007, SEC-003, SEC-020, SEC-021, AUD-006 |
| Druck | PRT-001, 002 (COULD), 004…012, 016…018, 020…022, 024, 025 |
| Betrieb Bridge/POS, Monitoring | OPS-007, 008, 012, 015, MON-004…007, 013, BAK-008 |
| Uploads (Artikelbilder/Logos) | SEC-011 |
| Datenübernahme Artikel | MIG-001, 002, 007, 008 |
| Leistung, Bedienung | NFR-001…004, 006, 007, 010, 011 |
| Tests | TST-009…011, 013, 030, 042 |

Abnahmekriterien:
1. Vollständiger Tischablauf (öffnen → Modifier/Allergie → Gang 1 senden → Gang 2 abrufen → Storno) auf zwei Tablets; Statuswechsel < 1 s auf dem zweiten Gerät.
2. Derselbe Ablauf bei getrenntem Internet; nach Wiederverbindung jedes Ereignis genau einmal in der Cloud.
3. Doppeltes „Senden“ → genau ein Bon; zwei Geräte am selben Tisch → kein Datenverlust, Konflikt angezeigt.
4. Drucker aus → Warteschlange, Alarm, Ersatzdrucker mit Kennzeichnung.
5. Bon-Snapshots enthalten alle Pflichtinhalte inkl. hervorgehobener Allergie.
6. Preisermittlung ≥ 50 Tabellenfälle grün; lokale POS-Aktion < 200 ms auf dem Referenz-Tablet.
7. Test an echter Hardware im Restaurant im Testbetrieb (keine echten Umsätze).

### Phase 3 – Rechnungen, Bargeld, Zahlungen, POS-Gutscheine, Anzahlungs-Ledger, Tagesabschluss, Finanzberichte

| Inhalt | Anforderungen |
|---|---|
| Belege | INV-001…015, 017…020, GEN-005, I18N-007, BAK-009, SEC-010 (SHOULD) |
| Steuern | TAX-004, TAX-006…011 |
| Bargeld, Tagesabschluss | CASH-001…015, OFF-011 (Kassenteil), OFF-027 |
| Zahlungen | PAY-001…012, 014…016, 020…024, SEC-015, MON-008, POS-024, POS-025 |
| Gutscheine (POS) | VOU-001…003, 005…010, 012 (PDF/Druck), 013…016, 018, 019, CAT-017, MIG-005 |
| Anzahlungs-Ledger | DEP-003, 005, 006, 008, 009, 011, 013 |
| Berichte, Export-Basis | RPT-001…005, 008…012, ACC-001, 002, 004…006, 008, STF-005, 006, AUD-005, AUD-008 |
| Druck Belege | PRT-013…015, 023 |
| Fiskal-Schnittstelle | ARC-015 |
| Firmenkunden | GST-008 |
| Tests | TST-014, 020…026, 041 |

Abnahmekriterien:
1. Belegnummern lückenlos/eindeutig bei 2 Geräten und Internetausfall (Test mit 10 000 Belegen).
2. Finanz- und Ledger-Tabellen mit Anwendungsrolle unveränderbar.
3. Korrektur nach Tagesabschluss im neuen Geschäftstag; Z-Bericht des Vortags bitgenau unverändert.
4. Teilen in allen vier Arten: Summe exakt; Rundungsregel getestet.
5. Zahlungsszenarien 2, 3, 4, 6, 8, 10 bestanden.
6. Steuer-Testkatalog vom Fiduciaire freigegeben und grün.
7. Berichte zweimal erzeugt → gleiche Prüfsumme.
8. Fiduciaire nimmt Musterbelege und Export-Basis ab.

### Phase 4 – Reservierung, Gäste, Datenschutz, Benachrichtigungen, Online-Shop, Anzahlungen online

| Inhalt | Anforderungen |
|---|---|
| Regeln, Verfügbarkeit | RES-001…010, 012…019 |
| Widget-Basis, Frontend | ARC-013 (reservation-web) |
| Widget | RES-020…037, 039, I18N-002, NFR-005, 008, 009 |
| Verwaltung | RES-040…057, RES-071, TBL-008, TBL-009, POS-021 |
| Tischzuweisung | RES-060…065 |
| Gäste, Datenschutz | GST-001…007, 009, 010, PRV-001…016, AUD-004 (Gästeteil), DR-006 |
| Benachrichtigungen | NOT-001, 003…008 (NOT-004 SHOULD), 010, 011, MON-009 |
| Öffentliche Endpunkte | SEC-016, SEC-022 |
| Online-Gutscheine, Anzahlungen, Garantie | VOU-004, 011, 012 (E-Mail), 020, DEP-001, 002, 004, 007, 012, PAY-017…019 |
| Offline-Reservierungsdaten | OFF-013, OFF-014 |
| Berichte | RPT-006 |
| Migration Zenchef | MIG-003, 004, 007, 008 |
| Tests | TST-016…018, 027, 040 |

Abnahmekriterien:
1. Widget in FR/DE/EN/LB; axe ohne kritische Befunde; vollständig per Tastatur.
2. Verfügbarkeit < 1 s (p95); 50 parallele Buchungen auf den letzten Platz → genau eine erfolgreich.
3. Gleichzeitige Änderung online/intern → Versionskonflikt, keine stille Überschreibung.
4. Tischzuweisungs-Katalog (≥ 30 Fälle) grün; Vorschlag manuell änderbar.
5. Anzahlung über Sandbox: Bestätigung erst nach Webhook; abgelaufener Halt gibt Platz frei.
6. Gesundheitsdaten nur mit Permission sichtbar; jeder Lesezugriff auditiert.
7. Anonymisierung entfernt personenbezogene Daten, Belege bleiben erhalten.
8. Zenchef-Probeimport in Staging mit Abgleichbericht.

### Phase 5 – Kitchen Display, Gruppen und Events

| Inhalt | Anforderungen |
|---|---|
| KDS | KDS-001…014, ARC-012, PRT-019, MON-004 |
| Gruppen/Events | EVT-001…014, RES-011, RES-038, DEP-010 |
| Mitarbeiterzeiten | STF-003, STF-004, STF-007 |

Abnahmekriterien:
1. KDS zeigt Bons < 1 s nach Senden; Status synchron mit POS.
2. Nach Neustart/Verbindungsabbruch alle offenen Bons vollständig, ohne Duplikate.
3. Event-Angebot: Versionen unveränderlich, Annahme mit Nachweis; Produktionsliste und XLSX-Auswahlliste stimmen mit der Gästeauswahl überein.
4. Bestätigtes Event blockiert Räume in der Verfügbarkeit.

### Phase 6 – Lager, Rezepturen, Lieferanten, Inventur, Wareneinsatz, Produktionsplanung

| Inhalt | Anforderungen |
|---|---|
| Lager und Rezepturen | STK-001…016, 018, 019, CAT-020 |
| Produktionsplanung | PLN-001…009 |
| Berichte | RPT-007, EVT-012 (Wareneinsatzteil) |

Abnahmekriterien:
1. Einheiten- und Rezeptkosten (inkl. Unterrezepte, Verluste) mit exakter Dezimalrechnung, Tabellentests grün.
2. Verkauf erzeugt theoretischen Verbrauch; Inventur erzeugt Korrekturbewegung mit Grund und Audit; Korrektur ohne Grund wird abgelehnt.
3. Wareneinsatzbericht reproduzierbar und an Stichproben von Hand nachgerechnet.
4. Produktionsaufgaben aus Eventmengen mit korrekter Rezeptskalierung.

### Phase 7 – Offline-Härtung, Konfliktlösung, Notfallbetrieb

| Inhalt | Anforderungen |
|---|---|
| Härtung | OFF-009, 012, 015, 016, 018, VOU-017 (falls DEC-016 = ja), DR-003, DR-007, POS-026 |
| Tests | TST-012 |

Abnahmekriterien:
1. Chaos-Suite (≥ 1 000 Abläufe) → Endzustand identisch mit Referenz.
2. Simulierter ganzer Abend offline (≥ 300 Positionen, ≥ 60 Belege) → vollständiger, idempotenter Sync.
3. Ersatz-Bridge in ≤ 30 Minuten durch eine angeleitete Person in Betrieb genommen, ohne Datenverlust.
4. Notfallhandbuch mit Personal geprobt.

### Phase 8 – Sicherheitsprüfung, Last, Backup-Restore, Buchhaltungsexport, Betriebsdoku

| Inhalt | Anforderungen |
|---|---|
| Sicherheit | SEC-018, 019, 023 |
| Last | NFR-012, NFR-014, TST-016 |
| Wiederherstellung | DR-002, DR-005, DR-008, BAK-010 |
| Export final | ACC-003, 007, 009, 010, INV-016 (falls nötig), PAY-013 |
| Betrieb | OPS-013 |

Abnahmekriterien:
1. Sicherheitsprüfung ohne offene hohe/kritische Befunde.
2. 3 × Spitzenlast ohne Verletzung der Zielzeiten.
3. Wiederherstellung auf neuem Server durch zweite Person innerhalb des RTO.
4. Fiduciaire nimmt das Exportformat schriftlich ab.
5. Betriebsdokumentation vollständig.

### Phase 9 – Parallelbetrieb, Korrektur, Abnahme, Produktionsstart

| Inhalt | Anforderungen |
|---|---|
| Parallelbetrieb und Start | DR-004, alle offenen MUST-Anforderungen |

Abnahmekriterien:
1. Parallelbetrieb über die mit DEC-033 festgelegte Dauer (Vorschlag ≥ 4 Wochen inkl. eines Monatsabschlusses) mit täglichem Abgleich gegen Lightspeed; Differenzen erklärt.
2. Keine offenen Fehler „kritisch“ oder „hoch“.
3. Finale Datenübernahmen abgeglichen.
4. Schulung aller Rollen abgeschlossen.
5. **Ausdrückliche schriftliche Freigabe** des Produktionsstarts durch den Betreiber.

## 3. Abhängigkeiten

```mermaid
flowchart LR
  P1[Phase 1 Fundament] --> P2[Phase 2 POS + Bridge + Druck]
  P2 --> P3[Phase 3 Finanzen]
  P1 --> P4[Phase 4 Reservierung]
  P3 --> P4
  P2 --> P5[Phase 5 KDS + Events]
  P4 --> P5
  P3 --> P6[Phase 6 Lager + Produktion]
  P2 --> P7[Phase 7 Offline-Härtung]
  P3 --> P7
  P5 --> P8[Phase 8 Sicherheit/Last/DR/Export]
  P6 --> P8
  P7 --> P8
  P8 --> P9[Phase 9 Parallelbetrieb + Start]
```

## 4. Option B: Zenchef zuerst ablösen (DEC-023, offen)

Reservierung braucht keine Kasse. Möglich ist:

1. Phase 1 → **Phase 4a** (Reservierung, Gäste, Benachrichtigungen, Widget; Anzahlungen
   online erst, wenn Phase 3 deren Ledger liefert – bis dahin Reservierungen ohne Anzahlung
   oder Anzahlung weiter über das bisherige Verfahren) → eigener Parallelbetrieb und
   Ablösung Zenchef → danach Phasen 2, 3, 4b (Anzahlungen, Online-Gutscheine), 5–9.
2. Vorteil: früher Nutzen, geringeres Risiko als die Kasse, frühe Erfahrung mit Betrieb und Monitoring.
3. Nachteil: Gästeumsatz und Lieblingsartikel (GST-005) sind erst nach der Kassenablösung verfügbar; Tischplan muss schon in Phase 4a fertig sein.

## 5. Grobe Aufwandsschätzung

Unverändert gegenüber Phase 0 (≈ 110–170 Personenwochen, ±50 %); die Vereinfachungen
aus dem Prüfbericht (K-01 bis K-14) senken den Aufwand der Offline-Teile schätzungsweise
um 5–10 Personenwochen. Neuschätzung nach Phase 1.
