# OWASP ASVS – Prüfliste (SEC-001)

Ziel: ASVS 4.0.3 Level 2. Stand: Phase 1 (2026-12-19). Bewertung je Kapitel für den Umfang von Phase 1
(Cloud-API, Backoffice, Datenbank). „Offen“ heißt: im Umfang einer späteren Phase oder abhängig vom Hosting.
Nachweis = Anforderungs-ID mit automatisiertem Test (siehe `docs/testing/traceability.md`).

| Kapitel | Stand Phase 1 | Nachweis | Offen |
|---|---|---|---|
| V1 Architektur | Mandantentrennung doppelt (Zugriffsschicht + RLS), getrennte DB-Rollen, öffentliche Endpunkte abschließend aufgezählt, Bedrohungen in SECURITY.md | SEC-024, SEC-014, SEC-016 | formales Threat Model je Phase (Phase 2 mit Bridge) |
| V2 Authentifizierung | Argon2id, 12+ Zeichen, Liste häufiger Passwörter, Sperre mit steigender Dauer, TOTP-Pflicht für OWNER/MANAGER/SUPER_ADMIN, Wiederherstellungscodes gehasht, Reset-Token einmalig 30 min | AUTH-001…010 | größere Liste kompromittierter Passwörter (KNOWN_ISSUES K-01) |
| V3 Sitzungen | Access 15 min, Refresh rotierend mit Wiederverwendungserkennung, HttpOnly/SameSite=Strict, absolute 7 Tage/Leerlauf 24 h, Widerruf einzeln/alle, Rotation nach Rechteänderung | AUTH-003/004/005/015, SEC-017 | `Secure`-Cookies erst mit HTTPS-Hosting zwingend (Konfiguration erzwingt sie für staging/production) |
| V4 Zugriffskontrolle | Permissions statt Rollennamen, jede Route mit Permission, Matrix-Test 401/403/fremder Mandant für alle Endpunkte, keine Rechteausweitung über Rollenvergabe | PERM-001/006, TST-006 | – |
| V5 Validierung | Zod für alle Eingaben, unbekannte Felder abgelehnt, Antworten gefiltert, Body-Limit 100 kB, nur parametrisierte Abfragen | SEC-006, SEC-007 | Uploads (Phase 2+, SEC-011) |
| V6 Kryptografie | AES-256-GCM-Feldverschlüsselung mit Schlüsselversion (TOTP, Gutscheincodes), HMAC-SHA-256 mit eigenem Schlüssel für die Gutscheinsuche (3.6a), Ed25519 für Geräte, HS256 mit 256-Bit-Geheimnis, CSPRNG | SEC-009, AUTH-011 | Schlüsselrotation dokumentieren (SEC-010); Wechsel des Gutschein-HMAC-Schlüssels offen (K-67) |
| V7 Fehler und Logs | strukturierte Logs, Redaktion von Geheimnissen, E-Mail maskiert, Fehlerantworten nur mit Code und Korrelations-ID, Audit-Log mit Hash-Kette | SEC-012, ARC-017, AUD-001/003 | zentrale Log-Ablage (Hosting, MON-012) |
| V8 Datenschutz | `Cache-Control: no-store`, keine personenbezogenen Daten in Monitoring, IP gekürzt | PRV-016 | Gästedaten ab Phase 4 |
| V9 Kommunikation | HSTS bei `COOKIE_SECURE=true`; Konfiguration verlangt HTTPS-Ursprung in staging/production | SEC-002 | TLS-Terminierung beim Hosting |
| V10 Schadcode | Abhängigkeits-Scan, Lizenz- und Pflegeprüfung, Secret-Scan, Lockfile | SEC-013, ARC-020 | – |
| V11 Geschäftslogik | Rate Limits, Einmal-Token (Challenge, Kopplung, Reset), optimistische Sperren (`version`) | AUTH-009, DB-008 | fachliche Abläufe ab Phase 2 |
| V12 Dateien | – | – | Uploads ab Phase 2+ (SEC-011) |
| V13 API | einheitliches Fehlerformat, OpenAPI aus Code, CSRF-Double-Submit für Cookie-Anfragen, Methoden je Route festgelegt | ARC-005, SEC-005 | – |
| V14 Konfiguration | Konfiguration per Zod geprüft, keine Geheimnisse im Repository/Image, Security-Header, CSP mit Nonce ohne `unsafe-inline` für Skripte, Container als Nicht-root | ARC-019, SEC-004, SEC-008 | Image-Härtung (nur Produktionsabhängigkeiten) in Phase 8 |
