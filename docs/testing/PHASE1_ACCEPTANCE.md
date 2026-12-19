# Manueller Abnahmeplan – Phase 1 „Fundament“

Ergänzt die automatisierte Abnahme (`pnpm test:acceptance --phase 1`). Alle Schritte nutzen nur das
fiktive Testrestaurant (Seed). **Keine echten BOHO-Daten verwenden.**

Durchführung: eine Person, die nicht entwickelt hat (Vier-Augen-Prinzip), ca. 90 Minuten.
Je Schritt „Bestanden / Nicht bestanden / Bemerkung“ eintragen. Phase 1 gilt erst als abgenommen,
wenn alle Schritte bestanden sind oder eine Abweichung ausdrücklich akzeptiert wurde.

## Vorbereitung

- Rechner mit Docker, Node 22 und pnpm (siehe `docs/operations/LOCAL_SETUP.md`).
- Eine Authenticator-App (z. B. auf dem Smartphone) für die Zwei-Faktor-Anmeldung.
- Ein HTTP-Client für API-Schritte (z. B. `curl`, Bruno oder Insomnia). Die API-Beschreibung liegt in `docs/api/openapi.json`.

## A. Installation und Betrieb

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| A-01 | Frischen Checkout nach `LOCAL_SETUP.md` §2 einrichten (ohne Hilfe der Entwickler). | Alle Befehle laufen ohne Fehler; Seed gibt PINs aus. | OPS-014, OPS-011 | |
| A-02 | Im Repository nach Passwörtern suchen: `git grep -i -E "password\s*=\s*['\"][^'\"]+"` und `.env` ist nicht eingecheckt (`git ls-files .env` leer). CI-Job „Secret-Scan“ ist grün. | Keine Treffer mit echten Werten; `.env.example` hat leere Werte. | SEC-008, OPS-010, Kriterium 8 | |
| A-03 | `pnpm test:acceptance --phase 1` ausführen. | Abschlussmeldung „Alle automatisierten Abnahmetests bestanden“. | TST-050, Kriterium 1 | |
| A-04 | `docker compose --profile app up -d --build`, danach `http://localhost:4000/api/v1/health/ready` aufrufen. | `status: ok`, `database/redis/worker: ok`; `http://localhost:3000` zeigt die Anmeldung. | ARC-022, MON-001…003, Kriterium 1 | |
| A-05 | Worker-Container stoppen (`docker compose stop worker`), nach 10 Minuten `health/ready` erneut aufrufen. Danach wieder starten. | `worker: fail`, `status: degraded`; nach Neustart wieder `ok`. | MON-003 | |
| A-06 | Letzten CI-Lauf auf GitHub öffnen. | Jobs „verify“, „Secret-Scan“, „Container-Images“ grün; Artefakt „berichte“ enthält die Rückverfolgbarkeitsmatrix. | OPS-003, TST-002 | |

## B. Anmeldung und Sitzungen (Backoffice `http://localhost:3000`)

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| B-01 | Mit `owner@demo-bistro.example.com` und dem Seed-Passwort anmelden. | Aufforderung zur Einrichtung der Zwei-Faktor-Anmeldung mit geheimem Schlüssel. | AUTH-006 | |
| B-02 | Schlüssel in der Authenticator-App hinzufügen, Code eingeben. | 10 Wiederherstellungscodes werden einmalig angezeigt; danach Übersicht mit „Bistro Démo“. Codes notieren. | AUTH-006, AUTH-007 | |
| B-03 | Abmelden, erneut anmelden, Code aus der App eingeben. | Anmeldung erfolgreich. Denselben Code ein zweites Mal verwenden (neue Anmeldung innerhalb von 30 s) wird abgelehnt. | AUTH-006 | |
| B-04 | Abmelden, anmelden und „Wiederherstellungscode verwenden“ wählen, einen notierten Code eingeben. Denselben Code bei einer weiteren Anmeldung erneut verwenden. | Erster Versuch erfolgreich, zweiter abgelehnt. | AUTH-007 | |
| B-05 | Mit `host@demo-bistro.example.com` 5-mal ein falsches Passwort eingeben, dann das richtige. | Nach dem 5. Fehlversuch „Konto vorübergehend gesperrt“; auch das richtige Passwort wird abgelehnt. | AUTH-008 | |
| B-06 | Als Owner unter „Benutzer“ beim Host „Entsperren“ wählen; Host meldet sich an. | Sperre aufgehoben, Anmeldung erfolgreich. Im Audit-Log stehen Fehlversuche, Sperre und Entsperrung. | AUTH-008, AUTH-017, AUD-004 | |
| B-07 | Host angemeldet: Menü prüfen; `http://localhost:3000/fr/users` direkt aufrufen. | Nur „Übersicht“ und „Sitzungen“ sichtbar; Benutzerseite zeigt eine übersetzte Fehlermeldung (keine Daten). | PERM-001, PERM-006 | |
| B-08 | Host in zwei Browsern anmelden. In Browser 1 unter „Sitzungen“ die andere Sitzung widerrufen. | Browser 2 landet beim nächsten Seitenaufruf auf der Anmeldung. | AUTH-015 | |
| B-09 | „Überall abmelden“ wählen. | Alle Sitzungen beendet, Anmeldung wird angezeigt. | AUTH-015 | |
| B-10 | Sprache auf Deutsch und Englisch umstellen; alle Seiten durchklicken. | Alle Texte übersetzt, keine Schlüssel wie `users.title` sichtbar; Datum im Format der Sprache, Zeitzone Luxemburg. | I18N-001, I18N-003, I18N-006, GEN-002 | |
| B-11 | Backoffice auf einem Tablet (oder Browser-Fenster 1024×768) bedienen. | Alles erreichbar, Schaltflächen mindestens fingergroß. | NFR-013 | |
| B-12 | In den Entwicklerwerkzeugen des Browsers: Cookies und Local Storage ansehen. | `boho_at`/`boho_rt` sind HttpOnly und SameSite=Strict; im Local Storage keine Tokens. | AUTH-005 | |

## C. Rollen, Benutzer, Mandanten (über die API)

Anmeldung per API: `POST /api/v1/auth/login` (Cookies speichern) – bei 2FA anschließend `/auth/mfa/verify`.
Für ändernde Anfragen den Wert des Cookies `boho_csrf` im Header `x-csrf-token` mitsenden.

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| C-01 | Als Owner `GET /api/v1/roles`. | 8 Systemrollen (ohne SUPER_ADMIN), jeweils mit Permissions. | PERM-002 | |
| C-02 | Eigene Rolle „Chef de rang“ anlegen (`POST /roles`) mit `order.create`, `reservation.view`. Danach `PATCH` auf eine Systemrolle versuchen. | Eigene Rolle angelegt; Systemrolle unveränderbar (`ROLE_SYSTEM_IMMUTABLE`). | PERM-010 | |
| C-03 | Als Manager eine Rolle mit `user.manage` anlegen (Manager besitzt sie nicht). | Abgelehnt (`FORBIDDEN`) – keine Rechteausweitung. | PERM-008 | |
| C-04 | Neuen Benutzer anlegen (`POST /users`) mit Passwort `passwortpasswort`. Danach mit einem 12+-Zeichen-Passwort ohne Muster. | Erster Versuch: `AUTH_PASSWORD_POLICY`; zweiter erfolgreich. | AUTH-002 | |
| C-05 | Dem neuen Benutzer Rollen zuweisen (`PUT /users/{id}/roles`), während er angemeldet ist. | Seine bestehende Sitzung wird beendet (nächster Aufruf 401); Audit-Eintrag mit Vorher/Nachher. | PERM-008, SEC-017 | |
| C-06 | Als `owner@demo-isolation.example.com` anmelden und `GET /users`, `GET /audit-logs`, sowie `PATCH /users/{id}` mit einer ID aus „Bistro Démo“ aufrufen. | Nur eigene Daten; fremde ID ergibt 404. | TEN-002, SEC-024 | |
| C-07 | Als `compta@demo-bistro.example.com` anmelden: `GET /audit-logs` und `POST /users`. | Audit-Log lesbar (ACCOUNTING hat `audit.view`); `POST /users` → 403. | PERM-001, PERM-002 | |
| C-08 | Als `platform@boho-demo.example.com` anmelden (2FA einrichten), `GET /platform/tenants`, dann `GET /users`. | Mandantenliste sichtbar; Benutzerdaten eines Mandanten **nicht** zugänglich. | PERM-002, TEN-005 | |

## D. Geräte und PIN

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| D-01 | Als Owner `POST /devices/pairing-codes` (Typ POS). | Code wird einmal angezeigt, gültig 10 Minuten. | AUTH-011 | |
| D-02 | Gerät simulieren: `pnpm --filter @boho/api exec vitest run -c vitest.integration.config.ts src/devices.int.test.ts` ausführen und Testablauf im Code nachvollziehen (Schlüsselpaar, Kopplung, Token, PIN-Anmeldung). | Alle Tests grün. | AUTH-011…013 | |
| D-03 | Gerät widerrufen (`POST /devices/{id}/revoke`), danach `POST /devices/token` mit dem Gerät. | 401 `DEVICE_REVOKED`; Audit-Eintrag vorhanden. | AUTH-012, Kriterium 3 | |

## E. Audit-Log, Datenbank, Backup

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| E-01 | Backoffice → Audit-Log → „Integrität prüfen“. | „Kette intakt“. | AUD-003 | |
| E-02 | `psql` als `boho_app`: `UPDATE audit_logs SET action='x';` und `DELETE FROM audit_logs;` | Beide Befehle scheitern. | AUD-002, Kriterium 5 | |
| E-03 | `psql` als `boho_app` ohne Mandantenkontext: `SELECT count(*) FROM users;` | Ergebnis 0 (RLS). | SEC-024, Kriterium 4 | |
| E-04 | Backup und Wiederherstellung nach `LOCAL_SETUP.md` §6 durchführen. | `backup: OK`, `restore-test: Plausibilität OK`; Backup-Datei ist ohne privaten Schlüssel nicht lesbar. | BAK-001, BAK-003, BAK-006, BAK-007, Kriterium 6 (ohne getrennten Ort, K-03) | |
| E-05 | Eine absichtlich fehlerhafte Migration testen: `pnpm --filter @boho/database exec vitest run -c vitest.integration.config.ts -t "Szenario 12"`. | Test grün: Datenbank unverändert, Migration nicht als angewendet markiert. | TST-008, Kriterium 7 | |
| E-06 | Logs der API (`docker compose logs api`) nach einer Anmeldung durchsuchen. | Keine Passwörter, Tokens oder PINs; E-Mail-Adressen maskiert. | SEC-012 | |

## F. Dokumentation

| Nr. | Schritt | Erwartetes Ergebnis | Ergebnis |
|---|---|---|---|
| F-01 | `CHANGELOG.md`, `docs/KNOWN_ISSUES.md`, `docs/DECISION_LOG.md` (DEC-041…051) lesen. | Änderungen und Abweichungen nachvollziehbar; offene Punkte akzeptiert oder zurückgewiesen. | |
| F-02 | `docs/testing/traceability.md` stichprobenartig prüfen (5 IDs). | Zu jeder ID existiert der genannte Test bzw. die begründete Ausnahme. | |

## Abnahmeerklärung

| Rolle | Name | Datum | Ergebnis |
|---|---|---|---|
| Betreiber (Owner) | | | |
| Prüfende Person | | | |
