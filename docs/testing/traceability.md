# Rückverfolgbarkeitsmatrix

Automatisch erzeugt von `scripts/traceability.mjs --phase 1` – nicht von Hand bearbeiten.
Ergebnis der Tests: siehe CI-Lauf desselben Commits (die Pipeline schlägt fehl, sobald ein Test fehlschlägt).

- MUST-Anforderungen mit Start bis Phase 1: **123**
- durch automatisierte Tests abgedeckt: **95**
- begründete Ausnahmen (manuell, Dokument, spätere Phase): **28**
- ohne Nachweis: **0**

| ID | Phase | Status | Nachweis |
|---|---|---|---|
| ACC-008 | 1 | Ausnahme (Später) | Phase 1 enthält noch keine exportrelevanten Buchhaltungsdaten; die Aufbewahrung des Audit-Logs ist durch den append-only-Test (AUD-007) belegt. Test mit Phase 3. |
| ARC-001 | 1 | Ausnahme (CI-Check) | Monorepo pnpm/Turborepo, `tsconfig.base.json` mit `strict`; Schritte „Lint“ und „Typprüfung“ laufen über alle Pakete. |
| ARC-002 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts |
| ARC-003 | 1 | Test | 2 Test(s): apps/api/src/worker.int.test.ts |
| ARC-004 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| ARC-005 | 1 | Test | 4 Test(s): apps/api/src/api.test.ts |
| ARC-013 | 1/4 | Test | 1 Test(s): apps/admin-web/e2e/admin.spec.ts |
| ARC-014 | 1 | Test | 4 Test(s): packages/integrations/src/integrations.test.ts |
| ARC-016 | 1 | Test | 1 Test(s): apps/api/src/matrix.int.test.ts |
| ARC-017 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts |
| ARC-018 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| ARC-019 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts |
| ARC-020 | 1 | Ausnahme (CI-Check) | Schritt „Lizenzen“ (`scripts/check-licenses.mjs`) erzeugt `docs/compliance/licenses.md`; Pflegeprüfung in `docs/compliance/dependency-review.md`. |
| AUD-001 | 1 | Test | 5 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/api.test.ts, packages/database/src/db.int.test.ts |
| AUD-002 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| AUD-004 | 1/2/3/4 | Test | 10 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/admin.int.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/files-import.int.test.ts, apps/api/src/floor.int.test.ts |
| AUD-007 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| AUD-009 | 1 | Test | 2 Test(s): packages/database/src/db.int.test.ts |
| AUTH-001 | 1 | Test | 4 Test(s): apps/api/src/auth.int.test.ts, packages/auth/src/auth.test.ts |
| AUTH-002 | 1 | Test | 6 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/auth.int.test.ts, packages/auth/src/auth.test.ts |
| AUTH-003 | 1 | Test | 5 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/matrix.int.test.ts, packages/auth/src/auth.test.ts |
| AUTH-004 | 1 | Test | 2 Test(s): apps/api/src/auth.int.test.ts |
| AUTH-005 | 1 | Test | 2 Test(s): apps/api/src/auth.int.test.ts |
| AUTH-006 | 1 | Test | 10 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/admin.int.test.ts, apps/api/src/auth.int.test.ts, packages/auth/src/auth.test.ts, packages/permissions/src/permissions.test.ts |
| AUTH-007 | 1 | Test | 5 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/auth.int.test.ts, packages/auth/src/auth.test.ts |
| AUTH-008 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts, packages/auth/src/auth.test.ts |
| AUTH-009 | 1 | Test | 2 Test(s): apps/api/src/auth.int.test.ts |
| AUTH-010 | 1 | Test | 7 Test(s): apps/api/src/auth.int.test.ts, apps/local-bridge/src/http/pos.test.ts, apps/pos-web/src/core/bridge-client.test.ts, apps/pos-web/src/core/device-key.test.ts |
| AUTH-011 | 1 | Test | 13 Test(s): apps/api/src/devices.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, apps/pos-web/src/core/device-key.test.ts, packages/auth/src/auth.test.ts |
| AUTH-012 | 1 | Test | 3 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/devices.int.test.ts |
| AUTH-013 | 1 | Test | 9 Test(s): apps/api/src/devices.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/http/lan.test.ts, apps/pos-web/e2e/pos.spec.ts, packages/auth/src/auth.test.ts |
| AUTH-015 | 1 | Test | 4 Test(s): apps/api/src/auth.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| AUTH-017 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts |
| BAK-001 | 1 | Test | 2 Test(s): packages/database/src/backup.int.test.ts |
| BAK-002 | 1 | Ausnahme (Blockiert) | WAL-Archivierung braucht das Ziel-Hosting (Q-TEC-01). Phase 1: tägliche Voll-Backups (BAK-001) mit Test. |
| BAK-003 | 1 | Test | 3 Test(s): packages/database/src/backup.int.test.ts |
| BAK-004 | 1 | Ausnahme (Blockiert) | Getrennter Speicherort mit Object Lock braucht Anbieterwahl (Q-TEC-01). `backup.sh` schreibt verschlüsselt in ein Verzeichnis, das an den Zielspeicher übergeben wird. |
| BAK-005 | 1 | Ausnahme (Blockiert) | Aufbewahrungslogik in `backup.sh` (35 Tage, Monatserste 12 Monate); Jahresaufbewahrung hängt von Q-LEG-06 ab. Unveränderliche Speicherung siehe BAK-004. |
| BAK-006 | 1 | Test | 2 Test(s): packages/database/src/backup.int.test.ts |
| BAK-007 | 1 | Test | 3 Test(s): packages/database/src/backup.int.test.ts |
| BAK-011 | 1 | Test | 1 Test(s): packages/database/src/backup.int.test.ts |
| BAK-012 | 1 | Test | 1 Test(s): packages/database/src/backup.int.test.ts |
| DB-001 | 1 | Test | 5 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts |
| DB-002 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| DB-003 | 1 | Test | 3 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts |
| DB-004 | 1 | Test | 5 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts, packages/domain/src/pricing.test.ts |
| DB-005 | 1 | Test | 6 Test(s): apps/admin-web/src/admin-web.test.ts, apps/pos-web/src/core/view.test.ts, packages/domain/src/domain.test.ts |
| DB-006 | 1/6 | Ausnahme (Später) | Phase 1 hat keine Lager- oder Rezeptmengen; Spalten entstehen mit Phase 6. Der Schema-Test verbietet bis dahin jede Dezimal-/Fließkommaspalte. |
| DB-007 | 1/3 | Test | 4 Test(s): packages/database/src/db.int.test.ts |
| DB-008 | 1 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| DB-009 | 1 | Test | 2 Test(s): packages/database/src/db.int.test.ts |
| DB-010 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| DB-011 | 1 | Test | 6 Test(s): apps/api/src/api.test.ts, apps/api/src/catalog.int.test.ts, packages/database/src/db.int.test.ts |
| DB-012 | 1 | Test | 1 Test(s): packages/validation/src/validation.test.ts |
| DB-014 | 1/3/4 | Test | 1 Test(s): packages/auth/src/auth.test.ts |
| DB-015 | 1 | Test | 3 Test(s): packages/database/src/db.int.test.ts |
| DR-001 | 1/8 | Ausnahme (Dokument) | RTO/RPO in `docs/DISASTER_RECOVERY.md` §1; Messung in der ersten Wiederherstellungsübung auf Staging (Phase 8). |
| GEN-001 | 1 | Ausnahme (Dokument) | Systemaufbau in `docs/ARCHITECTURE.md`; Phase 1 legt alle Apps an (Platzhalter für spätere Phasen, siehe `apps/*/README.md`). |
| GEN-002 | 1 | Test | 6 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/domain.test.ts, packages/translations/src/translations.test.ts, packages/validation/src/validation.test.ts |
| GEN-003 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/domain.test.ts |
| GEN-004 | 1 | Test | 5 Test(s): apps/api/src/admin.int.test.ts, apps/pos-web/src/core/view.test.ts, packages/database/src/db.int.test.ts, packages/validation/src/validation.test.ts |
| GEN-006 | 1 | Test | 8 Test(s): apps/api/src/api.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| MON-001 | 1 | Test | 1 Test(s): apps/api/src/auth.int.test.ts |
| MON-002 | 1 | Test | 1 Test(s): apps/api/src/auth.int.test.ts |
| MON-003 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/worker.int.test.ts |
| MON-010 | 1 | Ausnahme (Blockiert) | Backup-Status und Speicherplatz-Überwachung brauchen Hosting/Monitoring (Q-TEC-01, Q-TEC-06). Phase 1: Readiness-Endpunkt und Worker-Heartbeat (MON-003, getestet). |
| MON-011 | 1 | Ausnahme (Blockiert) | Alarmkanäle nach Q-TEC-06 offen. Phase 1: Worker protokolliert `fatal` mit `alert`-Feld; `backup.sh`/`restore-test.sh` rufen `BACKUP_ON_FAILURE` (getestet, BAK-011). |
| MON-012 | 1 | Ausnahme (Blockiert) | Zentrale Log-Ablage hängt vom Hosting ab. Phase 1: strukturierte, redigierte JSON-Logs (SEC-012, ARC-018, getestet). |
| MON-014 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| NFR-013 | 1 | Test | 1 Test(s): apps/admin-web/e2e/admin.spec.ts |
| NOT-010 | 1/2/3/4 | Test | 1 Test(s): apps/api/src/worker.int.test.ts |
| OPS-001 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| OPS-002 | 1 | Ausnahme (Blockiert) | Container-Images werden in CI gebaut (Job „Container-Images“); Registry und Infrastructure-as-Code hängen vom Hosting ab. |
| OPS-003 | 1 | Ausnahme (CI-Check) | `.github/workflows/ci.yml` mit allen Stufen; Deploy-Stufen folgen mit dem Hosting. |
| OPS-004 | 1 | Ausnahme (Blockiert) | `backup.sh --label vor-migration` ist vorbereitet und getestet (BAK-012); Einbindung in das Produktions-Deployment folgt mit dem Hosting. |
| OPS-005 | 1 | Ausnahme (Blockiert) | Geschützte GitHub-Umgebung für Produktion wird mit dem Hosting angelegt; es gibt in Phase 1 keinen Deploy-Schritt. |
| OPS-006 | 1 | Ausnahme (Dokument) | Rollback-Verfahren in `docs/DEPLOYMENT.md`; Migrationen sind transaktional (TST-008, getestet). |
| OPS-009 | 1 | Ausnahme (Dokument) | SemVer und `CHANGELOG.md`; Release-Notizen DE/FR ab dem ersten Release an den Betreiber. |
| OPS-010 | 1 | Ausnahme (Manuell) | Keine Geheimnisse im Repository (Secret-Scan in CI, `.env` in `.gitignore`, `.env.example` leer); Abnahmeschritt A-02. |
| OPS-011 | 1 | Test | 6 Test(s): packages/database/src/db.int.test.ts |
| OPS-014 | 1 | Ausnahme (Manuell) | `docs/operations/LOCAL_SETUP.md`; Abnahmeschritt A-01 (neue Person richtet die Umgebung ein). |
| PAY-002 | 1/3 | Test | 5 Test(s): packages/integrations/src/integrations.test.ts |
| PAY-003 | 1/3 | Test | 6 Test(s): packages/integrations/src/integrations.test.ts |
| PERM-001 | 1 | Test | 16 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/admin.int.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/files-import.int.test.ts, apps/api/src/floor.int.test.ts, apps/api/src/matrix.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts, packages/domain/src/order/machine.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-002 | 1 | Test | 9 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-003 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| PERM-004 | 1 | Test | 7 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/order/machine.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-006 | 1 | Test | 3 Test(s): apps/api/src/devices.int.test.ts, apps/api/src/matrix.int.test.ts |
| PERM-008 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| PERM-010 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| PRV-016 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| SEC-001 | 1 | Ausnahme (Dokument) | `docs/security/asvs-checklist.md` mit Stand Phase 1. |
| SEC-002 | 1 | Test | 3 Test(s): apps/api/src/api.test.ts, apps/local-bridge/src/core/bridge.test.ts, packages/offline-sync/src/sync.test.ts |
| SEC-004 | 1/4 | Test | 3 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/auth.int.test.ts |
| SEC-005 | 1 | Test | 4 Test(s): apps/admin-web/src/admin-web.test.ts, apps/api/src/auth.int.test.ts |
| SEC-006 | 1 | Test | 11 Test(s): apps/api/src/api.test.ts, apps/api/src/auth.int.test.ts, apps/api/src/matrix.int.test.ts, packages/printing/src/codepage.test.ts, packages/validation/src/commands.test.ts, packages/validation/src/validation.test.ts |
| SEC-007 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| SEC-008 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts, packages/database/src/database.test.ts |
| SEC-009 | 1 | Test | 4 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/floor.int.test.ts, packages/auth/src/auth.test.ts |
| SEC-012 | 1 | Test | 6 Test(s): apps/api/src/api.test.ts, apps/local-bridge/src/http/pos.test.ts, packages/database/src/database.test.ts |
| SEC-013 | 1 | Ausnahme (CI-Check) | Schritte „Abhängigkeits-Scan“ (`pnpm audit --audit-level high`) und „Image-Scan“ (Trivy, HIGH/CRITICAL). |
| SEC-014 | 1 | Test | 11 Test(s): apps/api/src/api.test.ts, packages/database/src/database.test.ts, packages/database/src/db.int.test.ts |
| SEC-017 | 1 | Test | 1 Test(s): apps/api/src/admin.int.test.ts |
| SEC-024 | 1 | Test | 15 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/api.test.ts, apps/api/src/devices.int.test.ts, apps/api/src/matrix.int.test.ts, packages/database/src/db.int.test.ts |
| SEC-025 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| STF-001 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| STF-002 | 1 | Test | 1 Test(s): apps/api/src/admin.int.test.ts |
| TEN-001 | 1 | Test | 2 Test(s): apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| TEN-002 | 1 | Test | 3 Test(s): apps/api/src/sync.int.test.ts, packages/database/src/db.int.test.ts |
| TEN-003 | 1 | Test | 4 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts, packages/validation/src/validation.test.ts |
| TEN-004 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| TST-001 | 1 | Ausnahme (CI-Check) | `scripts/traceability.mjs` meldet Tests mit unbekannten IDs und schlägt mit `--check` fehl. |
| TST-002 | 1 | Ausnahme (CI-Check) | Schritt „Rückverfolgbarkeitsmatrix“; Artefakt `berichte`. |
| TST-003 | 1 | Ausnahme (CI-Check) | `scripts/check-commit-refs.mjs` warnt bei Pull Requests ohne `Refs:`-Zeile. |
| TST-004 | 1/2/3/4/5/6/7 | Test | 1 Test(s): packages/domain/src/domain.test.ts |
| TST-005 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| TST-006 | 1 | Test | 6 Test(s): apps/api/src/matrix.int.test.ts |
| TST-007 | 1/3 | Test | 2 Test(s): packages/database/src/db.int.test.ts |
| TST-008 | 1 | Test | 4 Test(s): packages/database/src/db.int.test.ts |
| TST-015 | 1 | Test | 2 Test(s): packages/database/src/backup.int.test.ts |
| TST-017 | 1/4 | Ausnahme (CI-Check) | Statische Analyse (ESLint, TypeScript strict), `pnpm audit`, Secret-Scan (gitleaks), Log-Redaktionstest (SEC-012). DAST ab Phase 4. |
| TST-019 | 1 | Ausnahme (CI-Check) | Schritt „Übersetzungen und fest codierte Texte“ (`check-i18n.mjs`, `check-hardcoded-text.mjs`). |
| TST-050 | 1/2/3/4/5/6/7/8/9 | Ausnahme (CI-Check) | `pnpm test:acceptance --phase 1` führt alle automatisierten Abnahmeprüfungen aus. |

## Weitere getestete Anforderungen (andere Prioritäten oder spätere Phasen)

ARC-006, ARC-007, ARC-010, ARC-011, AUD-003, AUD-006, AUTH-014, AUTH-016, BAK-008, CAT-001, CAT-002, CAT-003, CAT-004, CAT-005, CAT-006, CAT-007, CAT-009, CAT-010, CAT-011, CAT-012, CAT-013, CAT-014, CAT-015, CAT-016, CAT-019, GEN-007, GEN-008, MIG-001, MIG-007, MIG-008, MON-004, MON-005, MON-006, MON-007, NFR-001, NFR-003, NFR-007, NFR-010, OFF-001, OFF-003, OFF-004, OFF-005, OFF-006, OFF-007, OFF-008, OFF-009, OFF-017, OFF-019, OFF-020, OFF-021, OFF-023, OPS-007, PERM-005, PERM-007, PERM-009, POS-001, POS-003, POS-004, POS-005, POS-006, POS-007, POS-008, POS-009, POS-010, POS-011, POS-012, POS-013, POS-014, POS-015, POS-016, POS-018, POS-019, POS-020, POS-022, PRT-001, PRT-004, PRT-005, PRT-006, PRT-007, PRT-008, PRT-009, PRT-010, PRT-011, PRT-012, PRT-016, PRT-017, PRT-018, PRT-019, PRT-021, PRT-022, PRT-024, PRT-025, PRV-011, SEC-003, SEC-010, SEC-011, SEC-015, SEC-016, SEC-019, TAX-001, TAX-002, TAX-003, TAX-005, TBL-001, TBL-002, TBL-003, TBL-004, TBL-005, TBL-006, TBL-007, TEN-005, TST-010, TST-011, TST-013, TST-030, TST-042, TST-043, TST-044, TST-045, TST-046, TST-047, TST-048, TST-049, TST-051, TST-052
