# BOHO OS – Sicherheit, Rechte, Audit, Datenschutz

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe**

Leitfaden: OWASP ASVS 4.x Level 2 und OWASP Top 10. Rechtliche Aussagen zum
Datenschutz sind technische Umsetzungsvorschläge und müssen von Ihrem
Datenschutzberater bestätigt werden (Q-LEG-10).

## 1. Authentifizierung (AUTH)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| AUTH-001 | MUST | Passwort-Hashing mit Argon2id; Parameter mindestens nach aktueller OWASP-Empfehlung, in der Konfiguration dokumentiert, Hashes mit Parametern gespeichert (spätere Erhöhung möglich). | 1 |
| AUTH-002 | MUST | Passwortrichtlinie: mindestens 12 Zeichen, keine erzwungenen Zeichenklassen, Prüfung gegen eine lokal vorgehaltene Liste bekannter kompromittierter Passwörter. | 1 |
| AUTH-003 | MUST | Access Tokens mit höchstens 15 Minuten Gültigkeit. | 1 |
| AUTH-004 | MUST | Rotierende Refresh Tokens; Wiederverwendung eines bereits rotierten Tokens widerruft die gesamte Token-Familie und wird auditiert. | 1 |
| AUTH-005 | MUST | Browser: Tokens ausschließlich in `HttpOnly`-, `Secure`-, `SameSite=Strict/Lax`-Cookies; nie in `localStorage`. | 1 |
| AUTH-006 | MUST | Zwei-Faktor-Authentifizierung (TOTP) Pflicht für OWNER, MANAGER und SUPER_ADMIN; für ACCOUNTING empfohlen (SHOULD, DEC-017). | 1 |
| AUTH-007 | MUST | Einmal-Wiederherstellungscodes für 2FA; nur als Hash gespeichert. | 1 |
| AUTH-008 | MUST | Sperre nach wiederholten Fehlversuchen (Standard: 5 Fehlversuche → 15 Minuten, danach steigend; konfigurierbar); Entsperrung durch Zeitablauf oder berechtigte Person. | 1 |
| AUTH-009 | MUST | Rate Limiting für Login, Passwort-Zurücksetzen, PIN-Prüfung, Gerätekopplung, Gutscheinprüfung (je IP, Konto, Gerät). | 1 |
| AUTH-010 | MUST | Passwort-Zurücksetzen per E-Mail-Link: einmalig, 30 Minuten gültig, keine Auskunft, ob ein Konto existiert. | 1 |
| AUTH-011 | MUST | Gerätekopplung: Berechtigte Person erzeugt im Backoffice einen kurzlebigen Kopplungscode; das Gerät erzeugt ein Schlüsselpaar, der öffentliche Schlüssel wird registriert; das Gerät ist an einen Standort gebunden. | 1 |
| AUTH-012 | MUST | Gerätewiderruf wirkt online sofort, im Restaurant beim nächsten Kontakt Bridge ↔ Cloud; die Bridge sperrt das Gerät dann auch offline. | 1 |
| AUTH-013 | MUST | Mitarbeiter-PIN (4–6 Ziffern) nur auf gekoppelten Geräten gültig; Hash mit Argon2id; eigene Fehlversuchssperre; PIN-Wechsel durch den Mitarbeiter selbst. | 1 |
| AUTH-014 | MUST | Offline-Anmeldung: Die Bridge hält PIN-Hashes und einen Rechte-Schnappschuss der Mitarbeiter ihres Standorts. Ohne Cloud-Kontakt bleibt der Schnappschuss höchstens 72 Stunden gültig (konfigurierbar); danach nur noch Anmeldung von Rollen mit `offline.extended` (Owner/Manager). | 2 |
| AUTH-015 | MUST | Übersicht aktiver Sitzungen und Geräte; einzelne oder alle Sitzungen widerrufbar. | 1 |
| AUTH-016 | MUST | Automatische Abmeldung am POS nach konfigurierbarer Inaktivität (Standard 60 s nach letzter Aktion; zurück zum PIN-Bildschirm). | 2 |
| AUTH-017 | MUST | Jede Anmeldung, Abmeldung, jeder Fehlversuch, jede Sperre wird auditiert (AUD-004). | 1 |
| AUTH-018 | SHOULD | E-Mail-Hinweis an den Benutzer bei Anmeldung von einem neuen Browser/Gerät. | 1 |
| AUTH-019 | OUT_OF_SCOPE | Single Sign-on (SAML/OIDC) und SMS-basierte 2FA. | – |

## 2. Rollen und Berechtigungen (PERM)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| PERM-001 | MUST | Prüfungen erfolgen ausschließlich über Permissions aus einem zentralen Katalog, nie über Rollennamen. | 1 |
| PERM-002 | MUST | Neun Standardrollen als Vorlagen (Matrix §2.1). SUPER_ADMIN ist eine Plattformrolle **ohne** Standardzugriff auf Gäste- und Finanzdaten eines Mandanten; Zugriff nur über einen zeitlich begrenzten, begründeten und auditierten Notfallzugang. | 1 |
| PERM-003 | MUST | Rollen werden je Standort zugewiesen; ein Benutzer kann je Standort unterschiedliche Rollen haben. | 1 |
| PERM-004 | MUST | Permissions können Einschränkungen tragen (z. B. maximaler Rabatt in %, maximaler Erstattungsbetrag). | 1 |
| PERM-005 | MUST | Manager-Freigabe: Eine fehlende Permission kann für **eine** Aktion durch PIN einer berechtigten Person erteilt werden; im Audit stehen beide Personen. | 2 |
| PERM-006 | MUST | Jede API-Anfrage wird serverseitig (Cloud bzw. Bridge) geprüft; das Ausblenden in der Oberfläche ist nur Komfort. | 1 |
| PERM-007 | MUST | Die Bridge prüft offline gegen den Rechte-Schnappschuss (AUTH-014). | 2 |
| PERM-008 | MUST | Änderungen an Rollen, Permissions und Zuordnungen werden mit Vorher/Nachher auditiert; der Benutzer muss sich danach neu authentifizieren (SEC-017). | 1 |
| PERM-009 | SHOULD | TEMPORARY_STAFF mit Ablaufdatum der Mitgliedschaft. | 1 |
| PERM-010 | MUST | Mandanten können Rollen kopieren und anpassen; Systemvorlagen bleiben unverändert. | 1 |

### 2.1 Permission-Katalog und Standardrollen (Vorschlag)

SA = SUPER_ADMIN, OW = OWNER, MA = MANAGER, AC = ACCOUNTING, SE = SERVICE, BA = BAR,
KI = KITCHEN, HO = HOST, TS = TEMPORARY_STAFF. ● = erlaubt, ◐ = mit Einschränkung, – = nein.

| Permission | SA | OW | MA | AC | SE | BA | KI | HO | TS |
|---|---|---|---|---|---|---|---|---|---|
| order.create / order.edit | – | ● | ● | – | ● | ● | – | – | ● |
| order.cancel (Storno nach Senden) | – | ● | ● | – | ◐ ¹ | ◐ ¹ | – | – | – |
| order.discount | – | ● | ● | – | ◐ ² | ◐ ² | – | – | – |
| order.price.override | – | ● | ● | – | – | – | – | – | – |
| order.transfer (Tisch übergeben/verschieben) | – | ● | ● | – | ● | ● | – | – | ◐ |
| payment.create | – | ● | ● | – | ● | ● | – | – | ● |
| payment.refund | – | ● | ● | ◐ | – | – | – | – | – |
| cash.drawer.open (ohne Verkauf) | – | ● | ● | – | – | ◐ | – | – | – |
| cash.session.open / cash.movement.create | – | ● | ● | – | ◐ ³ | ● | – | – | – |
| cash.session.close | – | ● | ● | – | – | ◐ | – | – | – |
| day.close | – | ● | ● | – | – | – | – | – | – |
| invoice.view | – | ● | ● | ● | ◐ ⁴ | ◐ ⁴ | – | – | ◐ ⁴ |
| invoice.issue | – | ● | ● | – | ● | ● | – | – | ● |
| invoice.correct (Gutschrift/Storno-Beleg) | – | ● | ● | ● | – | – | – | – | – |
| invoice.reprint (Duplikat) | – | ● | ● | ● | ● | ● | – | – | – |
| report.financial.view | – | ● | ● | ● | – | – | – | – | – |
| report.operational.view | – | ● | ● | ● | – | – | ● | ● | – |
| export.accounting | – | ● | – | ● | – | – | – | – | – |
| reservation.view | – | ● | ● | – | ● | ● | ● | ● | ● |
| reservation.create / reservation.edit | – | ● | ● | – | ● | – | – | ● | – |
| reservation.override (über Kapazität) | – | ● | ● | – | – | – | – | ◐ | – |
| guest.view | – | ● | ● | – | ● | – | – | ● | – |
| guest.sensitive.view | – | ● | ● | – | ◐ ⁵ | – | ◐ ⁵ | ◐ ⁵ | – |
| guest.export / guest.anonymize / guest.merge | – | ● | ◐ | – | – | – | – | – | – |
| voucher.sell / voucher.redeem | – | ● | ● | – | ● | ● | – | ● | – |
| voucher.extend / voucher.cancel / voucher.refund | – | ● | ● | ◐ | – | – | – | – | – |
| deposit.manage / deposit.refund | – | ● | ● | ◐ | – | – | – | ◐ | – |
| product.edit / price.edit | – | ● | ● | – | – | – | – | – | – |
| product.soldout.toggle | – | ● | ● | – | ● | ● | ● | – | – |
| table.layout.edit | – | ● | ● | – | – | – | – | – | – |
| kds.operate | – | ● | ● | – | – | ● | ● | – | ● |
| stock.view / stock.count | – | ● | ● | ● | – | ● | ● | – | – |
| stock.adjust / stock.purchase | – | ● | ● | – | – | – | ◐ | – | – |
| production.manage | – | ● | ● | – | – | – | ● | – | – |
| event.manage | – | ● | ● | – | – | – | – | ◐ | – |
| timeclock.self | – | ● | ● | ● | ● | ● | ● | ● | ● |
| timeclock.manage | – | ● | ● | – | – | – | – | – | – |
| user.manage / role.manage | ◐ ⁶ | ● | ◐ | – | – | – | – | – | – |
| device.manage | ◐ ⁶ | ● | ● | – | – | – | – | – | – |
| settings.edit | ◐ ⁶ | ● | ◐ | – | – | – | – | – | – |
| audit.view | ◐ ⁶ | ● | ◐ | ● | – | – | – | – | – |
| offline.extended | – | ● | ● | – | – | – | – | – | – |
| tenant.manage | ● | – | – | – | – | – | – | – | – |

¹ nur eigene Bestellungen, innerhalb von X Minuten nach Senden, sonst Manager-Freigabe ·
² bis Grenze (Vorschlag 10 %), darüber Manager-Freigabe · ³ nur bei Kellner-Portemonnaie ·
⁴ nur Belege des eigenen Tages · ⁵ nur Gäste der aktuellen eigenen Reservierung/Bestellung
(DEC-014) · ⁶ nur über Notfallzugang. Die endgültige Matrix legen Sie fest (Q-OPS-06).

## 3. Allgemeine Sicherheit (SEC)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| SEC-001 | MUST | Entwicklung nach OWASP ASVS Level 2; Prüfliste in `docs/security/asvs-checklist.md`, gepflegt je Phase. | 1 |
| SEC-002 | MUST | Nur HTTPS (TLS 1.2+), HSTS; kein unverschlüsselter Endpunkt in Cloud-Umgebungen. | 1 |
| SEC-003 | MUST | LAN-Verkehr Bridge ↔ Geräte über TLS mit standortspezifischem Zertifikat; Geräte authentifizieren sich mit ihrem Geräteschlüssel. Das Restaurant-WLAN gilt als nicht vertrauenswürdig. | 2 |
| SEC-004 | MUST | Security Header (CSP ohne `unsafe-inline` für Skripte, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors` – für das Widget gezielt nur die eigene Webseite). | 1/4 |
| SEC-005 | MUST | CSRF-Schutz für cookie-basierte Anfragen (SameSite + Token für zustandsändernde Anfragen). | 1 |
| SEC-006 | MUST | Serverseitige Validierung **aller** externen Eingaben mit Zod: API, Sync-Ereignisse, Webhooks, Importe, Uploads. Unbekannte Felder werden abgelehnt. | 1 |
| SEC-007 | MUST | Datenbankzugriffe parametrisiert (Prisma); rohe SQL-Abfragen nur mit Parametern und Code-Review-Pflicht. | 1 |
| SEC-008 | MUST | Keine Secrets im Repository oder in Images; Secret-Store der Hosting-Umgebung; Secret-Scan in CI und als Pre-commit-Empfehlung. | 1 |
| SEC-009 | MUST | Verschlüsselung ruhender Daten durch den Anbieter + Feldverschlüsselung (AES-256-GCM, Schlüssel außerhalb der Datenbank) für Gesundheitsdaten, TOTP-Geheimnisse, Gutscheincodes. | 1 |
| SEC-010 | SHOULD | Dokumentierte Schlüsselrotation ohne Ausfall (Schlüsselversion je verschlüsseltem Wert). | 3 |
| SEC-011 | MUST | Uploads: Typ-Whitelist (Prüfung des Inhalts, nicht nur der Endung), Größenlimit, Malwareprüfung (ClamAV) vor Freigabe, Ablage im Objektspeicher, nie ausführbar, Auslieferung mit `Content-Disposition`. | 2 |
| SEC-012 | MUST | Log-Redaktion: keine Passwörter, PINs, Tokens, Kopplungscodes, Gutscheincodes, Gesundheitsdaten; E-Mail/Telefon nur maskiert. Automatischer Test prüft die Redaktion. | 1 |
| SEC-013 | MUST | Abhängigkeits- und Container-Scanning in CI; Build schlägt bei bekannten hohen/kritischen Schwachstellen ohne dokumentierte Ausnahme fehl. | 1 |
| SEC-014 | MUST | Getrennte Datenbankrollen: Migration (DDL), Anwendung (DML ohne UPDATE/DELETE auf append-only-Tabellen), Berichte (nur lesend). | 1 |
| SEC-015 | MUST | Webhooks werden per Signatur geprüft und ohne gültige Signatur verworfen (PAY-008). | 3 |
| SEC-016 | MUST | **Öffentliche Endpunkte** (Widget, Gutscheinshop, Gruppenanfrage, Self-Service-Links) sind eine explizite, abschließend aufgezählte Ausnahme von „Authentifizierung für alle Endpunkte“: öffentlicher Mandantenschlüssel, Captcha bei schreibenden Aktionen, Rate Limit, minimale Datenausgabe; Änderungs-/Stornolinks über signierte, ablaufende, einmalig widerrufbare Tokens. Freigabe: DEC-015. | 4 |
| SEC-017 | MUST | Sitzungsrotation nach Anmeldung, 2FA-Bestätigung und Rechteänderung. | 1 |
| SEC-018 | SHOULD | Direkter Zugriff auf die Produktionsdatenbank nur über Notfallverfahren mit Begründung, zeitlicher Begrenzung und Protokoll. | 8 |
| SEC-019 | SHOULD | Externer Penetrationstest vor dem Produktionsstart. | 8 |
| SEC-020 | MUST | Bridge-Härtung: Festplattenverschlüsselung, keine eingehenden Verbindungen aus dem Internet, Fernwartung nur über ausgehenden, authentifizierten Tunnel, automatische Sicherheitsupdates des Betriebssystems außerhalb der Servicezeiten. | 2 |
| SEC-021 | SHOULD | Tablets im Kiosk-/Geführten Modus bzw. über MDM verwaltet. | 2 |
| SEC-022 | MUST | Schutz gegen Aufzählung: Gutschein- und Reservierungscodes mit hoher Entropie; Prüfanfragen begrenzt; keine Auskunft über Existenz ohne vollständigen Code. | 3/4 |
| SEC-023 | MUST | Dokumentiertes Vorgehen bei Sicherheitsvorfällen inkl. Prüfung der Meldepflicht an die Datenschutzbehörde (CNPD) innerhalb der gesetzlichen Frist. | 8 |
| SEC-024 | MUST | Tenant-Isolation zweifach: (1) Datenzugriffsschicht erzwingt `tenantId` aus dem Anfragekontext; (2) PostgreSQL Row-Level-Security mit transaktionsgebundenem Mandantenkontext. Automatisierte Negativtests mit zwei Mandanten. | 1 |
| SEC-025 | MUST | Prinzip der minimalen Rechte für Dienste, Datenbankrollen, Cloud-Konten und CI-Tokens. | 1 |

## 4. Audit-Log (AUD)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| AUD-001 | MUST | Felder: tenantId, locationId, userId/employeeId, deviceId, action, resourceType, resourceId, before, after, reason, occurredAt (UTC), receivedAt, ip (soweit zulässig, gekürzt), correlationId, approvedBy (bei Manager-Freigabe). | 1 |
| AUD-002 | MUST | Append-only: Anwendungsrolle ohne UPDATE/DELETE, Trigger lehnt Änderungen ab; keine Lösch- oder Bearbeitungsfunktion in der Anwendung. | 1 |
| AUD-003 | SHOULD | Hash-Verkettung je Quelle (je Bridge und Cloud); Prüfwerkzeug erkennt Lücken oder Manipulation. | 1 |
| AUD-004 | MUST | Protokollpflichtige Aktionen mindestens: Anmeldung/Fehlversuch/Sperre, Rechte- und Rollenänderung, Gerätekopplung/-widerruf, Preisänderung, Rabatt, Storno, Retoure, Rückerstattung, Rechnungskorrektur, Duplikatdruck, Kassenöffnung, Kassenabschluss, Bargeldbewegung, Schublade ohne Verkauf, Tagesabschluss, Gutscheinänderung, Anzahlungsänderung, Einstellungsänderung, Export sensibler Daten, Lesezugriff auf Gesundheitsdaten, Anonymisierung, Zusammenführung von Gästen, Notfallzugang. | 1–4 |
| AUD-005 | MUST | Auswertung im Backoffice mit Filtern (Zeitraum, Mitarbeiter, Aktion, Ressource) nur mit `audit.view`. | 3 |
| AUD-006 | MUST | Offline entstandene Einträge behalten ursprünglichen Zeitpunkt und Gerät und werden mitsynchronisiert. | 2 |
| AUD-007 | MUST | Aufbewahrung mindestens so lange wie die zugehörigen Buchhaltungsdaten (Q-LEG-06). | 1 |
| AUD-008 | MUST | Export des Audit-Logs als CSV; der Export selbst wird protokolliert. | 3 |
| AUD-009 | MUST | Audit-Einträge zu finanziellen Aktionen werden in derselben Transaktion wie die Aktion geschrieben. | 1 |

## 5. Datenschutz (PRV)

| ID | Prio | Anforderung | Phase |
|---|---|---|---|
| PRV-001 | MUST | Datenschutzhinweise versioniert und mehrsprachig; im Widget, Gutscheinshop und Gruppenformular verlinkt; bestätigte Version wird gespeichert. | 4 |
| PRV-002 | MUST | Dokumentation der Verarbeitungszwecke und Rechtsgrundlagen als Zuarbeit für das Verarbeitungsverzeichnis (`docs/compliance/processing-activities.md`). | 4 |
| PRV-003 | MUST | Marketing-Einwilligung je Kanal (E-Mail, SMS), nicht vorausgewählt; Nachweis mit Textversion, Zeitpunkt, Quelle, Kanal. | 4 |
| PRV-004 | MUST | Widerruf jederzeit (Link in jeder Marketing-Nachricht, im Backoffice, über Self-Service); wirkt sofort. | 4 |
| PRV-005 | MUST | Auskunft und Datenexport je Gast (maschinenlesbar JSON/CSV + lesbares PDF). | 4 |
| PRV-006 | MUST | Berichtigung über das Backoffice mit Audit. | 4 |
| PRV-007 | MUST | Löschung bzw. Anonymisierung: personenbezogene Daten werden entfernt oder ersetzt; Belege mit Aufbewahrungspflicht bleiben erhalten und verweisen auf den anonymisierten Gast; Firmendaten auf Rechnungen bleiben, soweit gesetzlich nötig. | 4 |
| PRV-008 | MUST | Einschränkung der Verarbeitung (Sperrung): Gast bleibt gespeichert, wird aber von Marketing, Suche und Statistik ausgenommen. | 4 |
| PRV-009 | MUST | Aufbewahrungsregeln je Datenkategorie konfigurierbar; täglicher Job mit Vorschau und Bericht; Ausführung protokolliert. | 4 |
| PRV-010 | MUST | Gesundheitsdaten im Gästeprofil (Allergien, Unverträglichkeiten) nur mit ausdrücklicher Einwilligung gespeichert, getrennt und verschlüsselt (`GuestHealth`), nur mit `guest.sensitive.view` lesbar, jeder Lesezugriff auditiert. | 4 |
| PRV-011 | MUST | Operativer Allergiehinweis an Reservierung/Bestellung/Bon enthält nur das Notwendige (Allergen, ggf. Sitzplatz), ist für die bearbeitenden Mitarbeiter sichtbar und wird mit der Bestellung archiviert, nicht im Gästeprofil gespeichert (DEC-014). | 2/4 |
| PRV-012 | MUST | Datenminimierung: Widget verlangt nur Name, Telefon oder E-Mail (Konfiguration), Personenzahl, Zeit; alles andere optional. | 4 |
| PRV-013 | MUST | Betroffenenanfragen werden als Vorgang mit Frist verfolgt; Erinnerung vor Fristablauf. | 4 |
| PRV-014 | MUST | Liste der Auftragsverarbeiter (Hosting, E-Mail, SMS, Zahlung, Monitoring) in `docs/compliance/subprocessors.md`. | 4 |
| PRV-015 | MUST | `reservation-web` setzt keine Tracking- oder Werbe-Cookies; nur technisch notwendige Speicherung. | 4 |
| PRV-016 | MUST | Logs und Monitoring enthalten keine Gesundheitsdaten und nur maskierte Kontaktdaten (SEC-012). | 1 |
