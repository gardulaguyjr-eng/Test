# Rückverfolgbarkeitsmatrix

Automatisch erzeugt von `scripts/traceability.mjs --phase 2` – nicht von Hand bearbeiten.
Ergebnis der Tests: siehe CI-Lauf desselben Commits (die Pipeline schlägt fehl, sobald ein Test fehlschlägt).

- MUST-Anforderungen mit Start bis Phase 2: **256**
- durch automatisierte Tests abgedeckt: **226**
- begründete Ausnahmen (manuell, Dokument, spätere Phase): **30**
- ohne Nachweis: **0**

| ID | Phase | Status | Nachweis |
|---|---|---|---|
| ACC-008 | 1 | Ausnahme (Später) | Phase 1 enthält noch keine exportrelevanten Buchhaltungsdaten; die Aufbewahrung des Audit-Logs ist durch den append-only-Test (AUD-007) belegt. Test mit Phase 3. |
| ARC-001 | 1 | Ausnahme (CI-Check) | Monorepo pnpm/Turborepo, `tsconfig.base.json` mit `strict`; Schritte „Lint“ und „Typprüfung“ laufen über alle Pakete. |
| ARC-002 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts |
| ARC-003 | 1 | Test | 2 Test(s): apps/api/src/worker.int.test.ts |
| ARC-004 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| ARC-005 | 1 | Test | 4 Test(s): apps/api/src/api.test.ts |
| ARC-006 | 2 | Test | 1 Test(s): apps/local-bridge/src/http/lan.test.ts |
| ARC-007 | 2 | Test | 1 Test(s): apps/local-bridge/src/core/bridge.test.ts |
| ARC-008 | 2 | Test | 1 Test(s): apps/local-bridge/src/ops/ops.test.ts |
| ARC-009 | 2 | Test | 1 Test(s): apps/api/src/bridge-chaos.int.test.ts |
| ARC-010 | 2 | Test | 5 Test(s): apps/local-bridge/src/http/pos.test.ts, apps/pos-web/e2e/pos.spec.ts |
| ARC-011 | 2 | Test | 1 Test(s): apps/pos-web/src/core/catalog.test.ts |
| ARC-013 | 1/4 | Test | 1 Test(s): apps/admin-web/e2e/admin.spec.ts |
| ARC-014 | 1 | Test | 4 Test(s): packages/integrations/src/integrations.test.ts |
| ARC-016 | 1 | Test | 1 Test(s): apps/api/src/matrix.int.test.ts |
| ARC-017 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts |
| ARC-018 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| ARC-019 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts |
| ARC-020 | 1 | Ausnahme (CI-Check) | Schritt „Lizenzen“ (`scripts/check-licenses.mjs`) erzeugt `docs/compliance/licenses.md`; Pflegeprüfung in `docs/compliance/dependency-review.md`. |
| ARC-021 | 2 | Ausnahme (2) | Ausnahme (Später) |
| AUD-001 | 1 | Test | 5 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/api.test.ts, packages/database/src/db.int.test.ts |
| AUD-002 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| AUD-004 | 1/2/3/4 | Test | 11 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/admin.int.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/files-import.int.test.ts, apps/api/src/finance.int.test.ts, apps/api/src/floor.int.test.ts |
| AUD-006 | 2 | Test | 2 Test(s): apps/api/src/sync.int.test.ts |
| AUD-007 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| AUD-009 | 1 | Test | 2 Test(s): packages/database/src/db.int.test.ts |
| AUTH-001 | 1 | Test | 5 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/payments.int.test.ts, packages/auth/src/auth.test.ts |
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
| AUTH-014 | 2 | Test | 3 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| AUTH-015 | 1 | Test | 4 Test(s): apps/api/src/auth.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| AUTH-016 | 2 | Test | 2 Test(s): apps/local-bridge/src/core/bridge.test.ts |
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
| CAT-001 | 2 | Test | 2 Test(s): apps/api/src/catalog.int.test.ts |
| CAT-002 | 2 | Test | 5 Test(s): apps/admin-web/e2e/catalog.spec.ts, apps/api/src/catalog.int.test.ts, apps/api/src/files-import.int.test.ts |
| CAT-003 | 2 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, packages/domain/src/pricing.test.ts |
| CAT-004 | 2 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, apps/pos-web/src/core/catalog.test.ts, packages/domain/src/pricing.test.ts |
| CAT-005 | 2 | Test | 2 Test(s): apps/api/src/catalog.int.test.ts |
| CAT-006 | 2 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, packages/database/src/db.int.test.ts, packages/domain/src/pricing.test.ts |
| CAT-007 | 2 | Test | 3 Test(s): apps/api/src/catalog.int.test.ts |
| CAT-008 | 2 | Test | 1 Test(s): packages/domain/src/pricing.test.ts |
| CAT-009 | 2 | Test | 11 Test(s): apps/admin-web/e2e/catalog.spec.ts, apps/admin-web/src/admin-web.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts, apps/pos-web/src/core/catalog.test.ts, packages/database/src/db.int.test.ts, packages/domain/src/pricing.test.ts |
| CAT-010 | 2 | Test | 6 Test(s): apps/admin-web/e2e/catalog.spec.ts, apps/api/src/catalog.int.test.ts, apps/pos-web/src/core/catalog.test.ts, packages/domain/src/pricing.test.ts |
| CAT-011 | 2 | Test | 3 Test(s): apps/api/src/catalog.int.test.ts, packages/domain/src/pricing.test.ts |
| CAT-012 | 2 | Test | 9 Test(s): apps/api/src/catalog.int.test.ts, apps/api/src/sync.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/http/lan.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, apps/pos-web/src/core/catalog.test.ts, packages/domain/src/pricing.test.ts |
| CAT-013 | 2 | Test | 2 Test(s): apps/api/src/floor.int.test.ts |
| CAT-014 | 2 | Test | 1 Test(s): packages/domain/src/order/machine.test.ts |
| CAT-015 | 2 | Test | 1 Test(s): apps/api/src/catalog.int.test.ts |
| CAT-016 | 2 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts |
| DB-001 | 1 | Test | 5 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts |
| DB-002 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| DB-003 | 1 | Test | 3 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts |
| DB-004 | 1 | Test | 5 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/domain.test.ts, packages/domain/src/pricing.test.ts |
| DB-005 | 1 | Test | 6 Test(s): apps/admin-web/src/admin-web.test.ts, apps/pos-web/src/core/view.test.ts, packages/domain/src/domain.test.ts |
| DB-006 | 1/6 | Ausnahme (Später) | Phase 1 hat keine Lager- oder Rezeptmengen; Spalten entstehen mit Phase 6. Der Schema-Test verbietet bis dahin jede Dezimal-/Fließkommaspalte. |
| DB-007 | 1/3 | Test | 7 Test(s): apps/api/src/finance.int.test.ts, packages/database/src/db.int.test.ts |
| DB-008 | 1 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| DB-009 | 1 | Test | 4 Test(s): apps/api/src/vouchers.int.test.ts, packages/database/src/db.int.test.ts |
| DB-010 | 1 | Test | 2 Test(s): apps/local-bridge/src/core/finance.test.ts, packages/database/src/db.int.test.ts |
| DB-011 | 1 | Test | 6 Test(s): apps/api/src/api.test.ts, apps/api/src/catalog.int.test.ts, packages/database/src/db.int.test.ts |
| DB-012 | 1 | Test | 1 Test(s): packages/validation/src/validation.test.ts |
| DB-014 | 1/3/4 | Test | 1 Test(s): packages/auth/src/auth.test.ts |
| DB-015 | 1 | Test | 3 Test(s): packages/database/src/db.int.test.ts |
| DB-017 | 2 | Test | 1 Test(s): apps/api/src/bridge-chaos.int.test.ts |
| DR-001 | 1/8 | Ausnahme (Dokument) | RTO/RPO in `docs/DISASTER_RECOVERY.md` §1; Messung in der ersten Wiederherstellungsübung auf Staging (Phase 8). |
| GEN-001 | 1 | Ausnahme (Dokument) | Systemaufbau in `docs/ARCHITECTURE.md`; Phase 1 legt alle Apps an (Platzhalter für spätere Phasen, siehe `apps/*/README.md`). |
| GEN-002 | 1 | Test | 6 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/domain.test.ts, packages/translations/src/translations.test.ts, packages/validation/src/validation.test.ts |
| GEN-003 | 1 | Test | 5 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/domain.test.ts |
| GEN-004 | 1 | Test | 5 Test(s): apps/api/src/admin.int.test.ts, apps/pos-web/src/core/view.test.ts, packages/database/src/db.int.test.ts, packages/validation/src/validation.test.ts |
| GEN-006 | 1 | Test | 8 Test(s): apps/api/src/api.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| GEN-007 | 2 | Test | 3 Test(s): apps/admin-web/e2e/catalog.spec.ts, apps/api/src/catalog.int.test.ts, apps/api/src/floor.int.test.ts |
| MIG-007 | 2/3/4 | Test | 4 Test(s): apps/api/src/files-import.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts |
| MIG-008 | 2/3/4 | Test | 4 Test(s): apps/api/src/files-import.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts |
| MON-001 | 1 | Test | 1 Test(s): apps/api/src/auth.int.test.ts |
| MON-002 | 1 | Test | 1 Test(s): apps/api/src/auth.int.test.ts |
| MON-003 | 1 | Test | 3 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/worker.int.test.ts |
| MON-004 | 2 | Test | 1 Test(s): apps/local-bridge/src/ops/ops.test.ts |
| MON-005 | 2 | Test | 3 Test(s): apps/api/src/sync.int.test.ts, apps/local-bridge/src/ops/ops.test.ts |
| MON-006 | 2 | Test | 3 Test(s): apps/api/src/sync.int.test.ts, apps/local-bridge/src/ops/ops.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| MON-007 | 2 | Test | 2 Test(s): apps/api/src/sync.int.test.ts, apps/local-bridge/src/ops/ops.test.ts |
| MON-010 | 1 | Ausnahme (Blockiert) | Backup-Status und Speicherplatz-Überwachung brauchen Hosting/Monitoring (Q-TEC-01, Q-TEC-06). Phase 1: Readiness-Endpunkt und Worker-Heartbeat (MON-003, getestet). |
| MON-011 | 1 | Ausnahme (Blockiert) | Alarmkanäle nach Q-TEC-06 offen. Phase 1: Worker protokolliert `fatal` mit `alert`-Feld; `backup.sh`/`restore-test.sh` rufen `BACKUP_ON_FAILURE` (getestet, BAK-011). |
| MON-012 | 1 | Ausnahme (Blockiert) | Zentrale Log-Ablage hängt vom Hosting ab. Phase 1: strukturierte, redigierte JSON-Logs (SEC-012, ARC-018, getestet). |
| MON-014 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| NFR-001 | 2 | Test | 3 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/view.test.ts |
| NFR-002 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| NFR-003 | 2 | Test | 3 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/local-bridge/src/core/bridge.test.ts |
| NFR-004 | 2/4 | Test | 2 Test(s): apps/api/src/catalog.int.test.ts |
| NFR-006 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| NFR-007 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| NFR-010 | 2 | Test | 3 Test(s): apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/bridge-client.test.ts, apps/pos-web/src/core/outbox.test.ts |
| NFR-011 | 2 | Test | 2 Test(s): apps/pos-web/e2e/pos.spec.ts |
| NFR-013 | 1 | Test | 1 Test(s): apps/admin-web/e2e/admin.spec.ts |
| NOT-010 | 1/2/3/4 | Test | 1 Test(s): apps/api/src/worker.int.test.ts |
| OFF-001 | 2/3 | Test | 4 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, packages/offline-sync/src/sync.test.ts |
| OFF-002 | 2 | Test | 1 Test(s): apps/local-bridge/src/core/bridge.test.ts |
| OFF-003 | 2 | Test | 10 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/outbox.test.ts, packages/offline-sync/src/sync.test.ts, packages/validation/src/commands.test.ts |
| OFF-004 | 2 | Test | 19 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/api/src/finance.int.test.ts, apps/api/src/sync.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/bridge-client.test.ts, apps/pos-web/src/core/outbox.test.ts, apps/pos-web/src/core/view.test.ts, packages/offline-sync/src/sync.test.ts |
| OFF-005 | 2 | Test | 10 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/api/src/sync.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, packages/offline-sync/src/sync.test.ts |
| OFF-006 | 2 | Test | 11 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/api/src/sync.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, packages/offline-sync/src/sync.test.ts |
| OFF-007 | 2 | Test | 6 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/api/src/sync.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| OFF-008 | 2 | Test | 5 Test(s): apps/api/src/sync.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, packages/domain/src/order/machine.test.ts, packages/domain/src/register/register.test.ts |
| OFF-009 | 2/7 | Test | 2 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/sync.int.test.ts |
| OFF-010 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| OFF-011 | 2/3 | Test | 1 Test(s): apps/api/src/bridge-chaos.int.test.ts |
| OFF-012 | 2/3 | Ausnahme (2) | Ausnahme (Später) |
| OFF-017 | 2 | Test | 3 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/core/card.test.ts |
| OFF-019 | 2 | Test | 5 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, apps/pos-web/src/core/bridge-client.test.ts, packages/domain/src/register/register.test.ts |
| OFF-020 | 2 | Test | 1 Test(s): packages/domain/src/order/machine.test.ts |
| OFF-021 | 2 | Test | 5 Test(s): apps/api/src/sync.int.test.ts, packages/offline-sync/src/sync.test.ts, packages/validation/src/commands.test.ts |
| OFF-022 | 2/7 | Test | 1 Test(s): apps/api/src/bridge-chaos.int.test.ts |
| OFF-023 | 2 | Test | 2 Test(s): apps/local-bridge/src/http/lan.test.ts, apps/pos-web/src/core/bridge-client.test.ts |
| OFF-024 | 2 | Test | 1 Test(s): infrastructure/bridge/test/scripts.test.sh |
| OFF-026 | 2 | Test | 1 Test(s): apps/local-bridge/src/core/bridge.test.ts |
| OPS-001 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| OPS-002 | 1 | Ausnahme (Blockiert) | Container-Images werden in CI gebaut (Job „Container-Images“); Registry und Infrastructure-as-Code hängen vom Hosting ab. |
| OPS-003 | 1 | Ausnahme (CI-Check) | `.github/workflows/ci.yml` mit allen Stufen; Deploy-Stufen folgen mit dem Hosting. |
| OPS-004 | 1 | Ausnahme (Blockiert) | `backup.sh --label vor-migration` ist vorbereitet und getestet (BAK-012); Einbindung in das Produktions-Deployment folgt mit dem Hosting. |
| OPS-005 | 1 | Ausnahme (Blockiert) | Geschützte GitHub-Umgebung für Produktion wird mit dem Hosting angelegt; es gibt in Phase 1 keinen Deploy-Schritt. |
| OPS-006 | 1 | Ausnahme (Dokument) | Rollback-Verfahren in `docs/DEPLOYMENT.md`; Migrationen sind transaktional (TST-008, getestet). |
| OPS-007 | 2 | Test | 3 Test(s): apps/local-bridge/src/ops/ops.test.ts, infrastructure/bridge/test/image-smoke.sh, infrastructure/bridge/test/scripts.test.sh |
| OPS-008 | 2 | Test | 1 Test(s): infrastructure/bridge/test/image-smoke.sh |
| OPS-009 | 1 | Ausnahme (Dokument) | SemVer und `CHANGELOG.md`; Release-Notizen DE/FR ab dem ersten Release an den Betreiber. |
| OPS-010 | 1 | Ausnahme (Manuell) | Keine Geheimnisse im Repository (Secret-Scan in CI, `.env` in `.gitignore`, `.env.example` leer); Abnahmeschritt A-02. |
| OPS-011 | 1 | Test | 7 Test(s): packages/database/src/db.int.test.ts |
| OPS-014 | 1 | Ausnahme (Manuell) | `docs/operations/LOCAL_SETUP.md`; Abnahmeschritt A-01 (neue Person richtet die Umgebung ein). |
| OPS-015 | 2 | Test | 1 Test(s): infrastructure/bridge/test/scripts.test.sh |
| PAY-002 | 1/3 | Test | 9 Test(s): apps/api/src/payments.int.test.ts, apps/local-bridge/src/http/lan.test.ts, packages/domain/src/register/register.test.ts, packages/integrations/src/integrations.test.ts |
| PAY-003 | 1/3 | Test | 8 Test(s): packages/integrations/src/integrations.test.ts |
| PERM-001 | 1 | Test | 20 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/admin.int.test.ts, apps/api/src/catalog.int.test.ts, apps/api/src/files-import.int.test.ts, apps/api/src/finance.int.test.ts, apps/api/src/floor.int.test.ts, apps/api/src/matrix.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts, apps/api/src/payments.int.test.ts, apps/api/src/vouchers.int.test.ts, apps/local-bridge/src/core/voucher.test.ts, packages/domain/src/order/machine.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-002 | 1 | Test | 10 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/vouchers.int.test.ts, packages/database/src/db.int.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-003 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| PERM-004 | 1 | Test | 7 Test(s): apps/api/src/admin.int.test.ts, packages/domain/src/order/machine.test.ts, packages/permissions/src/permissions.test.ts |
| PERM-005 | 2 | Test | 3 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/http/lan.test.ts |
| PERM-006 | 1 | Test | 3 Test(s): apps/api/src/devices.int.test.ts, apps/api/src/matrix.int.test.ts |
| PERM-007 | 2 | Test | 1 Test(s): apps/api/src/sync.int.test.ts |
| PERM-008 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| PERM-010 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| POS-001 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-003 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-004 | 2 | Test | 5 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/pricing.test.ts |
| POS-005 | 2 | Test | 4 Test(s): apps/pos-web/src/core/catalog.test.ts, packages/domain/src/order/machine.test.ts |
| POS-006 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-007 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/pricing.test.ts |
| POS-008 | 2 | Test | 4 Test(s): apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/catalog.test.ts, packages/domain/src/order/machine.test.ts |
| POS-009 | 2 | Test | 5 Test(s): apps/api/src/catalog.int.test.ts, packages/domain/src/order/machine.test.ts |
| POS-010 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-011 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-012 | 2 | Test | 3 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/pricing.test.ts |
| POS-013 | 2 | Test | 3 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/pricing.test.ts |
| POS-014 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-015 | 2 | Test | 3 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/pricing.test.ts |
| POS-016 | 2 | Test | 4 Test(s): apps/pos-web/e2e/pos.spec.ts, packages/domain/src/order/machine.test.ts, packages/offline-sync/src/sync.test.ts |
| POS-017 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| POS-018 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-019 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-020 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| POS-023 | 2 | Test | 2 Test(s): apps/pos-web/e2e/pos.spec.ts |
| PRT-001 | 2 | Test | 4 Test(s): apps/api/src/floor.int.test.ts, packages/printing/src/node/transport.test.ts |
| PRT-004 | 2 | Test | 5 Test(s): apps/local-bridge/src/core/bridge.test.ts, packages/printing/src/node/transport.test.ts, packages/printing/src/retry.test.ts |
| PRT-005 | 2 | Test | 13 Test(s): apps/api/src/floor.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, packages/database/src/db.int.test.ts, packages/printing/src/node/transport.test.ts, packages/printing/src/retry.test.ts |
| PRT-006 | 2 | Test | 9 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/floor.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, packages/database/src/db.int.test.ts |
| PRT-007 | 2 | Test | 4 Test(s): apps/api/src/floor.int.test.ts, packages/domain/src/order/machine.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-008 | 2 | Test | 4 Test(s): packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-009 | 2 | Test | 3 Test(s): packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-010 | 2 | Test | 4 Test(s): packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-011 | 2 | Test | 10 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/core/finance.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts, packages/printing/src/node/transport.test.ts, packages/printing/src/retry.test.ts |
| PRT-012 | 2 | Test | 6 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/floor.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/http/lan.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-016 | 2 | Test | 11 Test(s): apps/api/src/floor.int.test.ts, packages/printing/src/codepage.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-017 | 2 | Test | 4 Test(s): apps/api/src/floor.int.test.ts, packages/printing/src/document.test.ts |
| PRT-018 | 2 | Test | 3 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/http/lan.test.ts, apps/pos-web/e2e/pos.spec.ts |
| PRT-019 | 2/5 | Test | 2 Test(s): apps/api/src/floor.int.test.ts |
| PRT-021 | 2 | Test | 2 Test(s): apps/api/src/floor.int.test.ts |
| PRT-024 | 2 | Test | 10 Test(s): packages/printing/src/document.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts |
| PRT-025 | 2 | Test | 7 Test(s): packages/printing/src/node/transport.test.ts |
| PRV-011 | 2/4 | Test | 1 Test(s): packages/domain/src/order/machine.test.ts |
| PRV-016 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| SEC-001 | 1 | Test | 1 Test(s): apps/local-bridge/src/core/card.test.ts |
| SEC-002 | 1 | Test | 3 Test(s): apps/api/src/api.test.ts, apps/local-bridge/src/core/bridge.test.ts, packages/offline-sync/src/sync.test.ts |
| SEC-003 | 2 | Test | 12 Test(s): apps/api/src/sync.int.test.ts, apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/core/finance.test.ts, apps/local-bridge/src/http/lan.test.ts, apps/local-bridge/src/http/pos.test.ts, apps/local-bridge/src/ops/ops.test.ts, infrastructure/bridge/test/image-smoke.sh |
| SEC-004 | 1/4 | Test | 3 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/auth.int.test.ts |
| SEC-005 | 1 | Test | 4 Test(s): apps/admin-web/src/admin-web.test.ts, apps/api/src/auth.int.test.ts |
| SEC-006 | 1 | Test | 11 Test(s): apps/api/src/api.test.ts, apps/api/src/auth.int.test.ts, apps/api/src/matrix.int.test.ts, packages/printing/src/codepage.test.ts, packages/validation/src/commands.test.ts, packages/validation/src/validation.test.ts |
| SEC-007 | 1 | Test | 1 Test(s): apps/api/src/api.test.ts |
| SEC-008 | 1 | Test | 2 Test(s): apps/api/src/api.test.ts, packages/database/src/database.test.ts |
| SEC-009 | 1 | Test | 4 Test(s): apps/api/src/auth.int.test.ts, apps/api/src/floor.int.test.ts, packages/auth/src/auth.test.ts |
| SEC-011 | 2 | Test | 22 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/api.test.ts, apps/api/src/files-import.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts, apps/api/src/modules/files/sniff.test.ts, packages/database/src/db.int.test.ts, packages/integrations/src/node/files.test.ts |
| SEC-012 | 1 | Test | 8 Test(s): apps/api/src/api.test.ts, apps/api/src/payments.int.test.ts, apps/local-bridge/src/http/lan.test.ts, apps/local-bridge/src/http/pos.test.ts, packages/database/src/database.test.ts |
| SEC-013 | 1 | Ausnahme (CI-Check) | Schritte „Abhängigkeits-Scan“ (`pnpm audit --audit-level high`) und „Image-Scan“ (Trivy, HIGH/CRITICAL). |
| SEC-014 | 1 | Test | 12 Test(s): apps/api/src/api.test.ts, packages/database/src/database.test.ts, packages/database/src/db.int.test.ts |
| SEC-017 | 1 | Test | 1 Test(s): apps/api/src/admin.int.test.ts |
| SEC-020 | 2 | Ausnahme (2) | Manuell |
| SEC-024 | 1 | Test | 18 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/api.test.ts, apps/api/src/devices.int.test.ts, apps/api/src/matrix.int.test.ts, packages/database/src/db.int.test.ts |
| SEC-025 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts |
| STF-001 | 1 | Test | 3 Test(s): apps/api/src/admin.int.test.ts |
| STF-002 | 1 | Test | 1 Test(s): apps/api/src/admin.int.test.ts |
| TAX-001 | 2 | Test | 7 Test(s): apps/admin-web/src/admin-web.test.ts, apps/api/src/catalog.int.test.ts, packages/database/src/db.int.test.ts, packages/domain/src/pricing.test.ts |
| TAX-002 | 2 | Test | 4 Test(s): apps/api/src/catalog.int.test.ts, apps/local-bridge/src/core/finance.test.ts, packages/domain/src/pricing.test.ts |
| TAX-003 | 2 | Test | 2 Test(s): packages/database/src/db.int.test.ts, packages/domain/src/pricing.test.ts |
| TAX-005 | 2/3 | Test | 3 Test(s): packages/domain/src/billing/billing.test.ts, packages/domain/src/billing/tax-catalog.test.ts, packages/domain/src/pricing.test.ts |
| TBL-001 | 2 | Test | 5 Test(s): apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| TBL-002 | 2 | Test | 9 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/floor.int.test.ts, packages/database/src/db.int.test.ts |
| TBL-003 | 2 | Test | 3 Test(s): apps/api/src/floor.int.test.ts |
| TBL-004 | 2 | Test | 4 Test(s): apps/api/src/floor.int.test.ts |
| TBL-005 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| TBL-006 | 2 | Test | 2 Test(s): packages/domain/src/order/machine.test.ts |
| TBL-007 | 2 | Test | 5 Test(s): packages/domain/src/order/machine.test.ts, packages/domain/src/register/register.test.ts |
| TEN-001 | 1 | Test | 5 Test(s): apps/api/src/floor.int.test.ts, apps/api/src/payments.int.test.ts, apps/api/src/vouchers.int.test.ts, packages/database/src/db.int.test.ts |
| TEN-002 | 1 | Test | 4 Test(s): apps/api/src/finance.int.test.ts, apps/api/src/sync.int.test.ts, packages/database/src/db.int.test.ts |
| TEN-003 | 1 | Test | 4 Test(s): apps/api/src/admin.int.test.ts, packages/database/src/db.int.test.ts, packages/validation/src/validation.test.ts |
| TEN-004 | 1 | Test | 4 Test(s): apps/api/src/admin.int.test.ts, apps/api/src/finance.int.test.ts |
| TST-001 | 1 | Ausnahme (CI-Check) | `scripts/traceability.mjs` meldet Tests mit unbekannten IDs und schlägt mit `--check` fehl. |
| TST-002 | 1 | Ausnahme (CI-Check) | Schritt „Rückverfolgbarkeitsmatrix“; Artefakt `berichte`. |
| TST-003 | 1 | Ausnahme (CI-Check) | `scripts/check-commit-refs.mjs` warnt bei Pull Requests ohne `Refs:`-Zeile. |
| TST-004 | 1/2/3/4/5/6/7 | Test | 1 Test(s): packages/domain/src/domain.test.ts |
| TST-005 | 1 | Test | 1 Test(s): packages/database/src/db.int.test.ts |
| TST-006 | 1 | Test | 6 Test(s): apps/api/src/matrix.int.test.ts |
| TST-007 | 1/3 | Test | 3 Test(s): packages/database/src/db.int.test.ts |
| TST-008 | 1 | Test | 4 Test(s): packages/database/src/db.int.test.ts |
| TST-009 | 2 | Test | 1 Test(s): apps/pos-web/e2e/pos.spec.ts |
| TST-010 | 2 | Test | 3 Test(s): apps/api/src/bridge-chaos.int.test.ts, packages/offline-sync/src/sync.test.ts |
| TST-011 | 2 | Test | 6 Test(s): apps/api/src/bridge-chaos.int.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts, packages/offline-sync/src/sync.test.ts |
| TST-013 | 2 | Test | 5 Test(s): packages/printing/src/codepage.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts, packages/printing/src/node/transport.test.ts, packages/printing/src/retry.test.ts |
| TST-015 | 1 | Test | 2 Test(s): packages/database/src/backup.int.test.ts |
| TST-017 | 1/4 | Ausnahme (CI-Check) | Statische Analyse (ESLint, TypeScript strict), `pnpm audit`, Secret-Scan (gitleaks), Log-Redaktionstest (SEC-012). DAST ab Phase 4. |
| TST-019 | 1 | Ausnahme (CI-Check) | Schritt „Übersetzungen und fest codierte Texte“ (`check-i18n.mjs`, `check-hardcoded-text.mjs`). |
| TST-030 | 2 | Test | 3 Test(s): packages/printing/src/document.test.ts, packages/printing/src/layouts/kitchen-ticket.test.ts |
| TST-042 | 2 | Test | 8 Test(s): packages/domain/src/pricing.test.ts |
| TST-043 | 2 | Test | 7 Test(s): apps/admin-web/e2e/catalog.spec.ts, apps/api/src/catalog.int.test.ts |
| TST-044 | 2 | Test | 7 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/floor.int.test.ts |
| TST-045 | 2 | Test | 7 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/files-import.int.test.ts, apps/api/src/modules/catalog/import/import.test.ts, packages/database/src/db.int.test.ts |
| TST-046 | 2 | Test | 2 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/api/src/floor.int.test.ts |
| TST-047 | 2 | Test | 10 Test(s): packages/domain/src/order/machine.test.ts, packages/offline-sync/src/sync.test.ts, packages/validation/src/commands.test.ts |
| TST-048 | 2 | Test | 9 Test(s): apps/local-bridge/src/core/bridge.test.ts, apps/local-bridge/src/core/catalog-check.test.ts, apps/local-bridge/src/http/lan.test.ts |
| TST-049 | 2 | Test | 5 Test(s): apps/admin-web/e2e/admin.spec.ts, apps/local-bridge/src/http/lan.test.ts, apps/local-bridge/src/sync/cloud-sync.test.ts |
| TST-050 | 1/2/3/4/5/6/7/8/9 | Ausnahme (CI-Check) | `pnpm test:acceptance --phase N` (N = 1, 2) führt alle automatisierten Abnahmeprüfungen der Phase aus. |
| TST-051 | 2 | Test | 10 Test(s): apps/local-bridge/src/http/pos.test.ts, apps/pos-web/e2e/pos.spec.ts, apps/pos-web/src/core/bridge-client.test.ts, apps/pos-web/src/core/catalog.test.ts, apps/pos-web/src/core/device-key.test.ts, apps/pos-web/src/core/outbox.test.ts, apps/pos-web/src/core/view.test.ts |

## Weitere getestete Anforderungen (andere Prioritäten oder spätere Phasen)

AUD-003, BAK-008, CASH-001, CASH-004, CASH-005, CASH-006, CASH-007, CASH-008, CASH-009, CASH-010, CASH-012, CASH-013, CASH-014, CAT-019, GEN-008, INV-001, INV-002, INV-003, INV-004, INV-005, INV-009, INV-010, INV-011, INV-012, INV-013, INV-017, INV-018, INV-020, MIG-001, MIG-005, MON-008, OFF-016, OFF-027, PAY-001, PAY-005, PAY-006, PAY-007, PAY-008, PAY-009, PAY-010, PAY-011, PAY-012, PAY-014, PAY-015, PAY-016, PAY-021, PAY-023, PAY-024, PERM-009, POS-022, POS-024, PRT-013, PRT-014, PRT-022, RPT-009, SEC-010, SEC-015, SEC-016, SEC-019, SEC-022, TAX-004, TAX-006, TAX-009, TAX-010, TAX-011, TEN-005, TST-020, TST-021, TST-022, TST-023, TST-026, TST-041, TST-052, TST-053, TST-054, TST-055, TST-056, TST-057, TST-058, TST-059, TST-060, TST-061, VOU-001, VOU-002, VOU-003, VOU-005, VOU-006, VOU-007, VOU-008, VOU-009, VOU-010, VOU-013, VOU-014, VOU-015, VOU-016, VOU-017, VOU-018, VOU-019
