# BOHO OS

Restaurant-Betriebssystem für Restaurant BOHO, Esch-sur-Alzette (Luxemburg).
Ziel: schrittweise Ablösung von Lightspeed Restaurant K-Series und Zenchef.

**Aktueller Stand:** Phase 1 „Fundament“ umgesetzt (Monorepo, Datenbank mit Mandantentrennung,
Authentifizierung, Rollen und Rechte, Audit-Log, API, Backoffice-Grundgerüst, CI, Backups).
Wartet auf die Abnahme durch den Betreiber; spätere Phasen beginnen erst nach Freigabe.
Es werden ausschließlich fiktive Testdaten verwendet.

## Schnellstart

```bash
corepack enable && pnpm install
pnpm setup:env && pnpm dev:up
pnpm db:migrate && pnpm db:seed
pnpm test:acceptance --phase 1
```

Details: [docs/operations/LOCAL_SETUP.md](docs/operations/LOCAL_SETUP.md) ·
Abnahme: [docs/testing/PHASE1_ACCEPTANCE.md](docs/testing/PHASE1_ACCEPTANCE.md) ·
Testergebnisse: [docs/testing/PHASE1_TEST_RESULTS.md](docs/testing/PHASE1_TEST_RESULTS.md) ·
Bekannte Einschränkungen: [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)

## Struktur

| Ordner | Inhalt |
|---|---|
| `apps/api` | Cloud-API (NestJS) und Worker (BullMQ) |
| `apps/admin-web` | Backoffice (Next.js) |
| `apps/pos-app`, `apps/reservation-web`, `apps/kitchen-display`, `apps/local-bridge` | Platzhalter späterer Phasen |
| `packages/database` | Prisma-Schema, Migrationen, RLS, Audit, Seed, Testdatenbanken |
| `packages/auth`, `permissions`, `validation`, `translations`, `domain`, `integrations` | gemeinsame Bausteine |
| `infrastructure/docker`, `infrastructure/backups` | Container und Backup-Skripte |
| `scripts/` | Prüfskripte (Rückverfolgbarkeit, Übersetzungen, Lizenzen, Abnahme) |

## Maßgebliche Dokumente

| Dokument | Inhalt | Anforderungs-Präfixe |
|---|---|---|
| [REVIEW_PHASE0.md](docs/REVIEW_PHASE0.md) | Prüfbericht: Widersprüche, fehlende Funktionen, Vereinfachungen | – |
| [PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Funktionale und nicht-funktionale Anforderungen, ID-Konventionen | GEN, TEN, I18N, CAT, TBL, POS, KDS, GST, NOT, EVT, PLN, STK, STF, RPT, MIG, NFR |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Systemarchitektur, Repository-Struktur | ARC |
| [DATABASE_MODEL.md](docs/DATABASE_MODEL.md) | Datenmodell und Modellregeln | DB |
| [SECURITY.md](docs/SECURITY.md) | Authentifizierung, Rechte, Sicherheit, Audit, Datenschutz | AUTH, PERM, SEC, AUD, PRV |
| [OFFLINE_STRATEGY.md](docs/OFFLINE_STRATEGY.md) | Offline-Betrieb, Synchronisation, Konfliktregeln | OFF |
| [PAYMENT_STRATEGY.md](docs/PAYMENT_STRATEGY.md) | Zahlungen, Gutscheine, Anzahlungen | PAY, VOU, DEP |
| [PRINTING_STRATEGY.md](docs/PRINTING_STRATEGY.md) | Küchenbons, Belege, Druckwarteschlange | PRT |
| [RESERVATION_RULES.md](docs/RESERVATION_RULES.md) | Verfügbarkeit, Widget, Verwaltung, Tischzuweisung | RES |
| [ACCOUNTING_REQUIREMENTS.md](docs/ACCOUNTING_REQUIREMENTS.md) | Rechnungen, Steuern, Bargeld, Fiduciaire-Export | INV, TAX, CASH, ACC |
| [TEST_STRATEGY.md](docs/TEST_STRATEGY.md) | Teststrategie, Rückverfolgbarkeit | TST |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Umgebungen, Deployment, Monitoring | OPS, MON |
| [DISASTER_RECOVERY.md](docs/DISASTER_RECOVERY.md) | Backup, Wiederherstellung, Notfall | BAK, DR |
| [ROADMAP.md](docs/ROADMAP.md) | Phasen, Zuordnung der IDs, Abnahmekriterien | – |
| [OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | Offene Fragen an den Betreiber | Q-* |
| [DECISION_LOG.md](docs/DECISION_LOG.md) | Entscheidungen mit Status | DEC |

`docs/phase-0/` enthält die erste Analyse als Verlauf; maßgeblich sind die Dokumente oben.
Weitere: [API (OpenAPI)](docs/api/openapi.json), [Sicherheit](docs/security/), [Lizenzen](docs/compliance/licenses.md),
[Rückverfolgbarkeit](docs/testing/traceability.md).

## Änderungsprotokoll

Siehe [CHANGELOG.md](CHANGELOG.md).
