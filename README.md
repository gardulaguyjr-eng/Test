# BOHO OS

Restaurant-Betriebssystem für Restaurant BOHO, Esch-sur-Alzette (Luxemburg).
Ziel: schrittweise Ablösung von Lightspeed Restaurant K-Series und Zenchef.

**Aktueller Stand:** Phase 0 (Spezifikation). Es existiert noch kein Anwendungscode.
Die Dokumente warten auf Freigabe durch den Betreiber.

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

## Änderungsprotokoll

Siehe [CHANGELOG.md](CHANGELOG.md).
