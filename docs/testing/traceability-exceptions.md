# Ausnahmen der Rückverfolgbarkeit (TST-002)

MUST-Anforderungen der Phasen 1 und 2, die **nicht durch einen automatisierten Test im Namen** nachgewiesen werden.
`scripts/traceability.mjs --check` akzeptiert nur die hier aufgeführten IDs. Jede Ausnahme nennt die Art und den Nachweis.

Arten:
- **CI-Check**: durch einen eigenen Schritt der Pipeline erzwungen (`.github/workflows/ci.yml`), nicht durch einen benannten Test.
- **Manuell**: Prüfung im manuellen Abnahmeplan `docs/testing/PHASE1_ACCEPTANCE.md` bzw. `PHASE2_ACCEPTANCE.md`.
- **Dokument**: Nachweis ist ein Dokument; Prüfung im Review.
- **Blockiert**: hängt von einer offenen Entscheidung ab (meist Hosting, Q-TEC-01); Teilumsetzung genannt. Siehe `docs/KNOWN_ISSUES.md`.
- **Später**: fachlich erst mit einer späteren Phase sinnvoll prüfbar; Phase 1 enthält keine betroffenen Daten.

| ID | Art | Begründung / Nachweis |
|---|---|---|
| ACC-008 | Später | Phase 1 enthält noch keine exportrelevanten Buchhaltungsdaten; die Aufbewahrung des Audit-Logs ist durch den append-only-Test (AUD-007) belegt. Test mit Phase 3. |
| ARC-001 | CI-Check | Monorepo pnpm/Turborepo, `tsconfig.base.json` mit `strict`; Schritte „Lint“ und „Typprüfung“ laufen über alle Pakete. |
| ARC-020 | CI-Check | Schritt „Lizenzen“ (`scripts/check-licenses.mjs`) erzeugt `docs/compliance/licenses.md`; Pflegeprüfung in `docs/compliance/dependency-review.md`. |
| BAK-002 | Blockiert | WAL-Archivierung braucht das Ziel-Hosting (Q-TEC-01). Phase 1: tägliche Voll-Backups (BAK-001) mit Test. |
| BAK-004 | Blockiert | Getrennter Speicherort mit Object Lock braucht Anbieterwahl (Q-TEC-01). `backup.sh` schreibt verschlüsselt in ein Verzeichnis, das an den Zielspeicher übergeben wird. |
| BAK-005 | Blockiert | Aufbewahrungslogik in `backup.sh` (35 Tage, Monatserste 12 Monate); Jahresaufbewahrung hängt von Q-LEG-06 ab. Unveränderliche Speicherung siehe BAK-004. |
| DB-006 | Später | Phase 1 hat keine Lager- oder Rezeptmengen; Spalten entstehen mit Phase 6. Der Schema-Test verbietet bis dahin jede Dezimal-/Fließkommaspalte. |
| DR-001 | Dokument | RTO/RPO in `docs/DISASTER_RECOVERY.md` §1; Messung in der ersten Wiederherstellungsübung auf Staging (Phase 8). |
| GEN-001 | Dokument | Systemaufbau in `docs/ARCHITECTURE.md`; Phase 1 legt alle Apps an (Platzhalter für spätere Phasen, siehe `apps/*/README.md`). |
| MON-010 | Blockiert | Backup-Status und Speicherplatz-Überwachung brauchen Hosting/Monitoring (Q-TEC-01, Q-TEC-06). Phase 1: Readiness-Endpunkt und Worker-Heartbeat (MON-003, getestet). |
| MON-011 | Blockiert | Alarmkanäle nach Q-TEC-06 offen. Phase 1: Worker protokolliert `fatal` mit `alert`-Feld; `backup.sh`/`restore-test.sh` rufen `BACKUP_ON_FAILURE` (getestet, BAK-011). |
| MON-012 | Blockiert | Zentrale Log-Ablage hängt vom Hosting ab. Phase 1: strukturierte, redigierte JSON-Logs (SEC-012, ARC-018, getestet). |
| OPS-002 | Blockiert | Container-Images werden in CI gebaut (Job „Container-Images“); Registry und Infrastructure-as-Code hängen vom Hosting ab. |
| OPS-003 | CI-Check | `.github/workflows/ci.yml` mit allen Stufen; Deploy-Stufen folgen mit dem Hosting. |
| OPS-004 | Blockiert | `backup.sh --label vor-migration` ist vorbereitet und getestet (BAK-012); Einbindung in das Produktions-Deployment folgt mit dem Hosting. |
| OPS-005 | Blockiert | Geschützte GitHub-Umgebung für Produktion wird mit dem Hosting angelegt; es gibt in Phase 1 keinen Deploy-Schritt. |
| OPS-006 | Dokument | Rollback-Verfahren in `docs/DEPLOYMENT.md`; Migrationen sind transaktional (TST-008, getestet). |
| OPS-009 | Dokument | SemVer und `CHANGELOG.md`; Release-Notizen DE/FR ab dem ersten Release an den Betreiber. |
| OPS-010 | Manuell | Keine Geheimnisse im Repository (Secret-Scan in CI, `.env` in `.gitignore`, `.env.example` leer); Abnahmeschritt A-02. |
| OPS-014 | Manuell | `docs/operations/LOCAL_SETUP.md`; Abnahmeschritt A-01 (neue Person richtet die Umgebung ein). |
| SEC-001 | Dokument | `docs/security/asvs-checklist.md` mit Stand Phase 1. |
| SEC-013 | CI-Check | Schritte „Abhängigkeits-Scan“ (`pnpm audit --audit-level high`) und „Image-Scan“ (Trivy, HIGH/CRITICAL). |
| TST-001 | CI-Check | `scripts/traceability.mjs` meldet Tests mit unbekannten IDs und schlägt mit `--check` fehl. |
| TST-002 | CI-Check | Schritt „Rückverfolgbarkeitsmatrix“; Artefakt `berichte`. |
| TST-003 | CI-Check | `scripts/check-commit-refs.mjs` warnt bei Pull Requests ohne `Refs:`-Zeile. |
| TST-017 | CI-Check | Statische Analyse (ESLint, TypeScript strict), `pnpm audit`, Secret-Scan (gitleaks), Log-Redaktionstest (SEC-012). DAST ab Phase 4. |
| TST-019 | CI-Check | Schritt „Übersetzungen und fest codierte Texte“ (`check-i18n.mjs`, `check-hardcoded-text.mjs`). |
| TST-050 | CI-Check | `pnpm test:acceptance --phase N` (N = 1, 2) führt alle automatisierten Abnahmeprüfungen der Phase aus. |
| ARC-021 | 2 | Ausnahme (Später) | Es gibt nur Version 1 des Sync-Protokolls. Getestet ist, dass unbekannte Versionen an Bridge und Cloud abgelehnt werden (OFF-021, `sync.int.test.ts`, `lan.test.ts`). Die Unterstützung der Vorversion wird mit der ersten Version 2 getestet. |
| OFF-012 | 2 | Ausnahme (Später) | Offline nicht verfügbare Funktionen (Kartenzahlung, Online-Reservierung, Gutscheine, Anzahlungen) entstehen erst in Phase 3/4; Anzeige und Test mit diesen Funktionen. |
| SEC-020 | 2 | Manuell | Festplattenverschlüsselung, Firewall, Tunnel und Betriebssystem-Updates sind Einrichtungsschritte am Gerät (`docs/operations/bridge-installation.md` §2), geprüft in `PHASE2_ACCEPTANCE.md` H-01…H-05. Automatisch geprüft: Container schreibgeschützt, ohne Capabilities (`image-smoke.sh`, `scripts.test.sh`). |
