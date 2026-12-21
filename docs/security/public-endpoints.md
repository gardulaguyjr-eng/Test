# Öffentliche Endpunkte (Ausnahme von Regel 25, SEC-016)

Alle API-Endpunkte verlangen Authentifizierung und Berechtigung – mit Ausnahme der hier abschließend
aufgeführten. Die Liste ist im Code `PUBLIC_ROUTES` (`apps/api/src/common/endpoint.ts`); ein Endpunkt
außerhalb der Liste kann nicht als öffentlich markiert werden (Start bricht ab), und ein Test vergleicht
Liste und Routen (`apps/api/src/api.test.ts`).

| Endpunkt | Warum ohne Anmeldung | Schutz |
|---|---|---|
| `GET /health/live`, `GET /health/ready` | Verfügbarkeitsprüfung durch Monitoring/Container (MON-001) | keine Daten außer Status und Version |
| `POST /payments/webhooks/:provider/:tenantId` | Statusmeldungen des Kartenanbieters (Modul 3.5, PAY-008) | Signatur (HMAC-SHA256, Vergleich in konstanter Zeit) vor jeder Verarbeitung, sonst 401 ohne Speicherung; höchstens 16 KB JSON; Rate Limit je IP; Duplikate und veraltete Ereignisse werden ignoriert; Status nur vorwärts; Nutzlast geschwärzt gespeichert; keine Daten in der Antwort |
| `POST /auth/login` | Anmeldung | Rate Limit je IP und Konto, Kontosperre (AUTH-008/009), gleiche Antwort für unbekannte Konten |
| `POST /auth/mfa/setup`, `/auth/mfa/activate`, `/auth/mfa/verify` | zweiter Schritt der Anmeldung | nur mit gültigem, 5 Minuten gültigem und einmal verwendbarem Challenge-Token aus dem ersten Schritt; Rate Limit; TOTP-Replay-Schutz |
| `POST /auth/refresh` | Verlängerung der Sitzung | nur mit gültigem Refresh-Cookie (HttpOnly, Pfad `/api/v1/auth`); Rotation, Wiederverwendung widerruft die Sitzung |
| `POST /auth/password/forgot`, `/auth/password/reset` | Passwort vergessen | keine Auskunft über Existenz des Kontos; Token einmalig, 30 Minuten (AUTH-010); Rate Limit |
| `POST /devices/pair` | Gerät hat noch keine Identität | nur mit Kopplungscode (10 Minuten, einmalig, von berechtigter Person erzeugt); Rate Limit |
| `POST /devices/token` | Gerät meldet sich an | signierte Geräte-Assertion (Ed25519, 60 s, Replay-Schutz); widerrufene Geräte abgelehnt |

## Local Bridge (LAN, Modul 2.8)

| Endpunkt | Warum ohne Anmeldung | Schutz |
|---|---|---|
| `GET /lan/v1/health` | Erreichbarkeitsprüfung im LAN | nur Status, „eingerichtet ja/nein“, Selbstprüfung bestanden ja/nein und Uhrzeit der Bridge (Uhrabgleich der Tablets, Modul 2.10), keine Betriebsdaten |
| `GET /lan/v1/metrics` | Abruf durch die Überwachung (Modul 2.11) | nicht öffentlich: eigenes Metrik-Token (kein Geräte- oder Benutzertoken), ohne Konfiguration nicht vorhanden (404); keine Personendaten, keine Beträge |
| `POST /lan/v1/device/pair` | Tablet hat noch keine Identität (Modul 2.10) | reicht nur Kopplungscode und öffentlichen Schlüssel an `POST /devices/pair` der Cloud weiter (dort Code-Prüfung, Ablauf, Rate Limit); höchstens 10 Versuche pro Minute an der Bridge; Gerät eines anderen Standorts abgelehnt; ohne Cloud 503 |
| `GET /`, `/assets/*`, `/sw.js`, `/manifest.webmanifest` | Auslieferung der Kassen-App (Modul 2.10) | nur statische Dateien ohne Daten; strenge Content-Security-Policy ohne Inline-Skripte; versteckte Dateien gesperrt |
| `POST /lan/v1/device/token` | Gerät meldet sich an der Bridge an | signierte Geräte-Assertion (Ed25519, Zielgruppe `boho-bridge:<Standort>`, Replay-Schutz); nur aktive Geräte aus den Stammdaten |

Öffentliche Endpunkte späterer Phasen (Reservierungs-Widget, Gutscheinshop, Gruppenanfrage,
Self-Service-Links) werden hier mit ihrem Schutz ergänzt, bevor sie freigeschaltet werden (DEC-015).
