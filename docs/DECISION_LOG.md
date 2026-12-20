# BOHO OS – Entscheidungsprotokoll

Stand: 2026-12-19 · Ersetzt `docs/phase-0/08-entscheidungen-betreiber.md` (alte IDs in Klammern).

Status: **PROPOSED** (Vorschlag, wartet auf Betreiber) · **ACCEPTED** · **REJECTED** ·
**SUPERSEDED** (abgelöst durch DEC-xxx). Einträge werden nie gelöscht; Änderungen
erzeugen einen neuen Eintrag. Bei Annahme werden Datum und entscheidende Person ergänzt.

| ID | Datum | Status | Entscheidung | Begründung / Alternativen | Betrifft |
|---|---|---|---|---|---|
| DEC-001 (D-1) | 2026-12-19 | PROPOSED | Gesamtumfang und angepasste Phasenfolge laut ROADMAP.md. | Anpassungen W-01…W-03 aus dem Prüfbericht. | ROADMAP |
| DEC-002 (E-1) | 2026-12-19 | PROPOSED | POS als React-Native-App (Expo). | Dauerhafter Speicher, Terminal-SDKs, Kiosk-Modus. Mit Thin-Client-Ansatz (DEC-025) ist eine PWA vertretbar und günstiger; Risiko: iOS kann Website-Speicher löschen, Terminal nur über Cloud-API. | ARC-011, OPS-008, TST-009 |
| DEC-003 (E-2) | 2026-12-19 | PROPOSED | Lokaler Mini-PC (`local-bridge`) ist Pflicht je Standort. | Ohne LAN-Instanz kein gemeinsamer Tischstatus und keine lückenlosen Nummern bei Internetausfall. | ARC-007, OFF-002 |
| DEC-004 | 2026-12-19 | PROPOSED | Zusätzliches Paket `packages/domain` für Geschäftslogik; `tax-engine`/`pricing-engine` bleiben als Fassaden. | Identische Berechnung auf Gerät, Bridge, Cloud. | ARC-009 |
| DEC-005 | 2026-12-19 | PROPOSED | Datenzugriff der Bridge (Prisma mit SQLite oder schlanke SQL-Schicht) wird zu Beginn von Phase 2 nach einem Prototyp entschieden. | Ziel: eine Schemaquelle; Prisma-Eignung für SQLite/Bridge prüfen. | ARC-008, DB-017 |
| DEC-006 | 2026-12-19 | PROPOSED | Jeder Nummernkreis hat genau eine Vergabestelle (Bridge oder Cloud). | Behebt W-04; keine Nummernkonflikte. | INV-004/005 |
| DEC-007 | 2026-12-19 | PROPOSED | Sync über Befehls-Outbox mit UUIDv7-Ereignis-ID, Standort-Sequenz der Bridge, idempotente Anwendung in der Cloud; **keine** Hybrid Logical Clock. | Vereinfachung K-01; Bridge ist einziger Schreiber je Standort. | OFF-003…006 |
| DEC-008 | 2026-12-19 | PROPOSED | Kartenzahlung semi-integriert über die Cloud-API des Anbieters; Offline-Autorisierung am Terminal nur, wenn der Anbieter sie bietet und Sie sie erlauben. | Behebt W-07; Karte braucht ohnehin Internet. | PAY-002, PAY-015 |
| DEC-009 (E-4) | 2026-12-19 | PROPOSED | Tenant-Isolation zusätzlich mit PostgreSQL Row-Level-Security. | Zweite Verteidigungslinie; Mehraufwand gering, wenn von Anfang an eingeführt. | SEC-024, DB-015 |
| DEC-010 (D-17) | 2026-12-19 | PROPOSED | Kreditkartengarantie nur über tokenisierte Zahlungsmethode/Vorautorisierung beim Anbieter; No-show-Gebühr nur mit ausdrücklicher Zustimmung. | PCI, keine Kartendaten bei uns. | PAY-018/019 |
| DEC-011 (E-5) | 2026-12-19 | PROPOSED | Audit append-only + DB-Rechte = MUST; Hash-Kette je Quelle = SHOULD. | Vereinfachung K-07, kein Schreib-Engpass. | AUD-002/003 |
| DEC-012 | 2026-12-19 | PROPOSED | Anzahlungsregeln/Online-Erhebung und Online-Gutscheinshop in Phase 4; Ledger und Verrechnung in Phase 3. | Behebt W-01/W-02. | ROADMAP, DEP-*, VOU-004 |
| DEC-013 | 2026-12-19 | PROPOSED | Produktionsplanung in Phase 6 (mit Rezepturen), nicht Phase 5. | Behebt W-03. | PLN-* |
| DEC-014 (D-23) | 2026-12-19 | PROPOSED | Trennung operativer Allergiehinweis (Bestellung/Bon, für Bearbeitende sichtbar) und Gesundheitsdaten im Gästeprofil (nur `guest.sensitive.view`, auditiert). | Behebt W-05. | PRV-010/011, POS-014 |
| DEC-015 | 2026-12-19 | PROPOSED | Öffentliche Endpunkte (Widget, Shop, Gruppenanfrage, Self-Service) als abschließend aufgezählte Ausnahme von Regel 25 mit Captcha, Rate Limit, signierten Tokens. | Behebt W-06; Gäste haben kein Konto. | SEC-016 |
| DEC-016 (D-19) | 2026-12-19 | PROPOSED | Gutscheineinlösung offline: **nicht erlaubt** (Standard). Alternative: erlaubt gegen Bridge-Cache mit Limit (z. B. 200 €). | Behebt W-08; Missbrauchsrisiko vs. Komfort – Ihre Entscheidung. | VOU-017, OFF-012 |
| DEC-017 | 2026-12-19 | PROPOSED | 2FA für ACCOUNTING empfohlen (SHOULD), Pflicht für OWNER/MANAGER/SUPER_ADMIN. | Zugriff auf Finanzdaten und Export. | AUTH-006 |
| DEC-018 | 2026-12-19 | PROPOSED | Kartenmarke und letzte 4 Ziffern speichern, wenn der Anbieter sie liefert. | Hilft bei Reklamationen; keine vollständigen Kartendaten. Alternative: gar nicht speichern. | PAY-001 |
| DEC-019 (D-9) | 2026-12-19 | PROPOSED | RTO 4 h / RPO 15 min für die Cloud; 30 min RTO bei Bridge-Ausfall. | Restaurantbetrieb läuft bei Cloud-Ausfall weiter. | DR-001 |
| DEC-020 (D-4) | 2026-12-19 | PROPOSED | Mindestens eine verantwortliche menschliche Person für Code-Review und Betrieb. | Qualität, Bereitschaft, Verantwortung für Produktion. | Q-TEC-03 |
| DEC-021 (D-5) | 2026-12-19 | PROPOSED | EU-Hosting mit verwalteter PostgreSQL; Backups bei zweitem Anbieter. | Datenschutz, Ausfallsicherheit. | Q-TEC-02, BAK-004 |
| DEC-022 (D-6) | 2026-12-19 | PROPOSED | Neues privates Repository `boho-os`. | Sauberer Verlauf, Zugriffsrechte. | Q-TEC-04 |
| DEC-023 (D-2) | 2026-12-19 | PROPOSED | Ablösereihenfolge: Option A (Kasse zuerst, wie vorgegeben) oder Option B (Zenchef zuerst). Empfehlung: Option B prüfen. | ROADMAP §4. | ROADMAP |
| DEC-024 | 2026-12-19 | PROPOSED | Bei Bridge-Ausfall Ersatz-Bridge (Cold Standby) statt Geräte-Notfallnummernkreisen. | Vereinfachung K-02; rechtlich klarer. | OFF-015/016 |
| DEC-025 | 2026-12-19 | PROPOSED | Tablets als Thin Clients (Outbox + Lese-Cache); volle lokale Datenbank nur auf der Bridge. | Vereinfachung K-04. | ARC-010 |
| DEC-026 | 2026-12-19 | PROPOSED | Bridge mit NestJS. | Vereinfachung K-05. | ARC-008 |
| DEC-027 | 2026-12-19 | PROPOSED | Übersetzbare Felder als JSON-Spalte. | Vereinfachung K-06. | DB-012 |
| DEC-028 | 2026-12-19 | PROPOSED | Tischbasierte Verfügbarkeit plus Kapazitäts-/Taktungsgrenzen. | Genauer als reine Platzzählung; verhindert unplatzierbare Buchungen. | RES-016 |
| DEC-029 | 2026-12-19 | PROPOSED | Automatische Tischzuweisung nur mit definierten Kombinationen. | Vereinfachung K-08. | RES-060…066 |
| DEC-030 | 2026-12-19 | PROPOSED | Offline-Gültigkeit des Rechte-Schnappschusses 72 h. | Sicherheit vs. langer Ausfall. | AUTH-014, OFF-018 |
| DEC-031 (E-7) | 2026-12-19 | PROPOSED | `FiscalAdapter` mit Leer-Implementierung vorsehen. | Vorbereitung auf Q-LEG-01 ohne Umbau. | ARC-015 |
| DEC-032 (D-14) | 2026-12-19 | PROPOSED | Geschäftstag-Grenze 05:00 Europe/Luxembourg. | Umsätze nach Mitternacht zählen zum Vortag. | GEN-003 |
| DEC-033 (D-3) | 2026-12-19 | PROPOSED | Parallelbetrieb mindestens 4 Wochen inkl. eines Monatsabschlusses. | Belastbarer Abgleich. | ROADMAP Phase 9 |
| DEC-034 (D-28) | 2026-12-19 | PROPOSED | Lightspeed-Connector nur lesend und nur nach ausdrücklicher Freigabe nutzen. | Datenschutz, keine Änderungen am Bestandssystem. | Q-TEC-07, MIG-001 |
| DEC-035 | 2026-12-19 | PROPOSED | Modularer Monolith; keine Microservices/Kubernetes. | Vereinfachung, ausreichend für Umfang. | ARC-023 |
| DEC-036 | 2026-12-19 | PROPOSED | Gemeinsame Kassenlade = MUST; Kellner-Portemonnaie = SHOULD nach Q-OPS-05. | Vereinfachung K-12. | CASH-002/003 |
| DEC-037 | 2026-12-19 | PROPOSED | Keine Migration historischer Lightspeed-Umsätze; Export wird archiviert. | Vereinfachung K-13. | MIG-006 |
| DEC-038 | 2026-12-19 | PROPOSED | Unbekannter Druckausgang → gekennzeichnete Wiederholung statt Risiko eines verlorenen Bons. | Küchenbon-Verlust wiegt schwerer als Duplikat. | PRT-011 |
| DEC-039 | 2026-12-19 | PROPOSED | Phase-0-Dokumente bleiben als Verlauf, maßgeblich sind die Dokumente unter `docs/`. | Nachvollziehbarkeit (Regel 26/28). | Dokumentation |
| DEC-040 (übrige D-*) | 2026-12-19 | PROPOSED | Übrige Betreiberentscheidungen aus Phase 0 (D-7 Domains, D-8 Alarmierung, D-11 Steuertabelle, D-12 Rundung, D-13 Nummernkreise, D-15 Trinkgeld, D-16 Zahlungsanbieter, D-18 Gutscheinregeln, D-20 Kassenpraxis, D-21 SMS, D-22 Aufbewahrung, D-24 Rabattgrenzen, D-25 Terrasse, D-26 Migrationsumfang, D-27 Portale) werden als Fragen in OPEN_QUESTIONS.md geführt und nach Antwort hier als eigene DEC-Einträge festgehalten. | Eine Quelle je Thema. | OPEN_QUESTIONS |

## Entscheidungen aus der Umsetzung von Phase 1

Technische Festlegungen, die bei der Umsetzung getroffen wurden. Sie ändern keine fachliche Anforderung;
Einträge mit Status PROPOSED brauchen die Bestätigung des Betreibers.

| ID | Datum | Status | Entscheidung | Begründung / Alternativen | Betrifft |
|---|---|---|---|---|---|
| DEC-041 | 2026-12-19 | ACCEPTED (technisch) | Row-Level-Security mit `ENABLE`, ohne `FORCE`. Die Eigentümerrolle `boho_owner` wird ausschließlich für Migrationen und Backups verwendet; Anwendung (`boho_app`) und Berichte (`boho_report`) unterliegen RLS; `boho_system` (BYPASSRLS) nur in Anmeldung, Geräten, Wächter und Plattformverwaltung – per Test erzwungen. | `FORCE` würde Migrationen und `pg_dump` des Eigentümers behindern. Risiko: Code mit Eigentümerrechten sähe alle Mandanten → keine Laufzeitverbindung als Eigentümer. | DB-015, SEC-014, SEC-024 |
| DEC-042 | 2026-12-19 | PROPOSED | Entwicklung vorerst im Repository `gardulaguyjr-eng/Test` auf dem Branch `claude/peaceful-goldberg-cjxxg1`. | Q-TEC-04 ist unbeantwortet; DEC-022 schlug ein neues privates Repository `boho-os` vor. Ein Umzug mit vollständiger Historie ist jederzeit möglich. | Q-TEC-04, DEC-022 |
| DEC-043 | 2026-12-19 | ACCEPTED (technisch) | Jede Migration ist in `BEGIN; … COMMIT;` eingeschlossen; ein Test prüft das. | `prisma migrate deploy` führt Migrationsdateien nicht in einer Transaktion aus. Ohne Klammer hinterlässt eine fehlerhafte Migration einen Teilzustand (Szenario 12). | TST-008, DB-010 |
| DEC-044 | 2026-12-19 | ACCEPTED (technisch) | Der Permission-Katalog ist Code (`packages/permissions`), keine Datenbanktabelle. `role_permissions.permissionKey` wird bei jeder Änderung gegen den Katalog geprüft. | Permissions ändern sich nur mit Code, der sie prüft; eine Tabelle könnte abweichen. Abweichung von DATABASE_MODEL §3.2 („Permission (global)“). | PERM-001, PERM-004 |
| DEC-045 | 2026-12-19 | ACCEPTED (technisch) | `RoleAssignment` statt `MembershipRole`: Rollen werden entweder einer Mitgliedschaft (Benutzer) oder einem Mitarbeiter (PIN) zugewiesen, optional auf einen Standort beschränkt. | Mitarbeiter ohne eigenes Konto brauchen Rollen; Standortbezug für spätere Standorte. | PERM-003, STF-002, TEN-004 |
| DEC-046 | 2026-12-19 | ACCEPTED (technisch) | Ergänzende Werkzeuge: `tsx` (Entwicklung, Seed, E2E-Server), `unplugin-swc` (nur Tests). NestJS-Abhängigkeiten werden explizit mit `@Inject()` angegeben. | Keine Stack-Änderung, nur Hilfswerkzeuge. `tsx`/esbuild erzeugen keine Decorator-Metadaten; explizite Injektion funktioniert mit jedem Build-Werkzeug (Test erzwingt sie). | ARC-002 |
| DEC-047 | 2026-12-19 | PROPOSED | Das Backoffice nutzt in Phase 1 eigene, schlanke Tailwind-Komponenten. shadcn/ui (Radix) wird mit den ersten umfangreichen Formularen in Phase 2 eingeführt. | Phase 1 hat nur Tabellen und Anmeldeformulare; shadcn/ui bringt viele Abhängigkeiten. Abweichung von ARC-013 bis Phase 2. | ARC-013 |
| DEC-048 | 2026-12-19 | ACCEPTED (technisch) | Backups werden mit `age` (öffentlicher Schlüssel auf dem Server, privater Schlüssel nur offline/in der Restore-Umgebung) verschlüsselt. | Asymmetrisch: ein kompromittierter Server kann alte Backups nicht entschlüsseln. Alternative GnuPG (komplexer). | BAK-003 |
| DEC-049 | 2026-12-19 | ACCEPTED (technisch) | Das Backoffice leitet `/api/v1/*` zur Laufzeit über `src/proxy.ts` an die API weiter (gleicher Ursprung, Cookies `SameSite=Strict`). | `rewrites()` in `next.config` werden beim Build festgeschrieben; die API-Adresse muss je Umgebung konfigurierbar sein. Kein CORS nötig. | AUTH-005, SEC-005 |
| DEC-050 | 2026-12-19 | PROPOSED | Platzhalter-Ordner der Kasse heißt `apps/pos-app` (Empfehlung DEC-002, React Native). Bei Entscheidung für eine PWA wird er in `apps/pos-web` umbenannt. | DEC-002 ist noch offen; der Ordner enthält nur eine README. | DEC-002, ARC-011 |
| DEC-051 | 2026-12-19 | ACCEPTED (technisch) | Sicherheits-Overrides in `pnpm-workspace.yaml` für transitive Abhängigkeiten (`effect` ≥ 3.22.1, `semver` ≥ 7.8.6), jeweils innerhalb der Hauptversion. | Hohe/mittlere Schwachstellen laut `pnpm audit`; Upstream-Pakete (Prisma, BullMQ) noch nicht aktualisiert. Entfernen, sobald Upstream nachzieht. | SEC-013 |

## Entscheidungen zu Beginn von Phase 2

| ID | Datum | Status | Entscheidung | Begründung / Alternativen | Betrifft |
|---|---|---|---|---|---|
| DEC-052 | 2026-12-20 | ACCEPTED (Betreiber) | DEC-002 entschieden: POS als **installierbare Web-App (PWA)**, ausgeliefert von der Bridge. Ordner `apps/pos-web` (ersetzt den Platzhalter `apps/pos-app`, DEC-050 damit erledigt). | Kartenzahlung läuft über die Cloud-API des Anbieters (DEC-008), Tablets halten nur kurzlebige Daten (DEC-025), vollständige automatische Tests mit Playwright möglich; keine Entwicklerkonten/MDM-Pflicht. Risiko: iOS-Speicher und Zertifikate im LAN (R2-2), Gegenmaßnahmen im Modul 2.8. Alternative React Native verworfen. | DEC-002, DEC-050, ARC-011, OPS-008, TST-009 |
| DEC-053 | 2026-12-20 | ACCEPTED (Betreiber) | Q-TEC-07: Der Lightspeed-Connector wird **nicht** genutzt. Phase 2 liefert einen allgemeinen CSV/XLSX-Import; die Lightspeed-Zuordnung folgt anhand einer gelieferten Exportdatei. | Keine Berührung des Bestandssystems. | MIG-001, DEC-034 |
| DEC-054 | 2026-12-20 | ACCEPTED (Betreiber, vorläufig) | Vorläufige Standards für Phase 2, alle im Backoffice änderbar: (1) Menüpreise anteilig nach Einzelpreisen auf Steuersätze verteilt (Q-LEG-13, Bestätigung Fiduciaire vor Phase 3); (2) Rabattgrenzen je Rolle nach SECURITY §2.1 (Q-FUN-01); (3) Kennzeichnungen vegan, vegetarisch, scharf zusätzlich zu den 14 EU-Allergenen (Q-FUN-09); (4) Gänge mit Gangabruf (Q-OPS-07); (5) fiktive Steuersätze und fiktiver Tischplan in den Testdaten (Q-LEG-03, Q-OPS-02). | Arbeiten ohne Blockade; keine echten Daten. | TAX-005, POS-015, CAT-007, POS-009 |
| DEC-055 | 2026-12-20 | PROPOSED | Das Backoffice bleibt in Modul 2.2 bei eigenen, zugänglichen Tailwind-Komponenten (Formulare, Auswahl, Checkbox-Gruppen, mehrsprachige Felder); shadcn/ui wird mit der Kassenoberfläche (Modul 2.10) neu bewertet. Ersetzt den Zeitpunkt aus DEC-047. | Die Katalogformulare kommen mit wenigen Bausteinen aus; shadcn/ui bringt Radix und viele Abhängigkeiten, die gepflegt und lizenzgeprüft werden müssen. Die Vorgabe lässt „vergleichbare zugängliche Komponenten“ zu. | ARC-013, DEC-047 |
| DEC-056 | 2026-12-20 | PROPOSED | Tabellen-Import/-Export mit `read-excel-file` und `write-excel-file` (XLSX) sowie `papaparse` (CSV), alle MIT. Virenprüfung über ClamAV (clamd, INSTREAM) hinter der `FileScanner`-Schnittstelle; Dateien werden nur nach erfolgreicher Prüfung angenommen. | `exceljs` ist seit Jahren ohne Release, das npm-Paket `xlsx` wird dort nicht mehr aktualisiert (Regel 29). Die gewählten Pakete sind gepflegt, klein und ohne native Abhängigkeiten. ClamAV ist quelloffen und selbst betreibbar (keine Dateien an Dritte). | SEC-011, GEN-008, CAT-019 |
| DEC-057 | 2026-12-20 | PROPOSED | Retouren (POS-011) verwenden das Recht `order.cancel` mit denselben Grenzen wie Storno; kein eigenes Recht `order.return`. Bereits angenommene Journal-Einträge werden bei Neuaufbau und Replikation nicht erneut gegen geänderte Rollen geprüft (Bridge führend). | Weniger Rechte, die gepflegt werden müssen; Verlauf bleibt reproduzierbar. | `docs/architecture/orders-and-sync.md` |
