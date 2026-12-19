# BOHO OS – Phase 0: Externe Anbieter

Alle Nennungen sind **Kandidaten zur Prüfung**, keine Festlegung. Vor einer Auswahl
werden Verfügbarkeit in Luxemburg, Vertragsbedingungen, Preise, API-Dokumentation,
Datenstandort und ein Auftragsverarbeitungsvertrag (DSGVO Art. 28) geprüft.
Abhängigkeiten werden immer hinter einer eigenen Abstraktion gekapselt.

| Bereich | Erforderlich? | Kandidaten (zu prüfen) | Anforderungen | Abstraktion |
|---|---|---|---|---|
| Kartenzahlung Terminal | Ja | bestehender Acquirer (F-PAY-1), Adyen, Stripe Terminal, Worldline, SumUp, CCV | Terminal-API (Cloud/LAN), Idempotenz, Webhooks, Sandbox, Verfügbarkeit in LU, Trinkgeld am Terminal, Vorautorisierung | `PaymentProvider` |
| Online-Zahlung (Anzahlung, Gutschein) | Ja | idealerweise derselbe Anbieter wie Terminal | Hosted Checkout (keine Kartendaten bei uns), Tokenisierung für Garantie, Teil-/Vollerstattung | `PaymentProvider` |
| Lokale Zahlungsarten | Klärung | Payconiq, Essensgutschein-Anbieter | je nach F-PAY-3 | `PaymentProvider` oder `EXTERNAL` |
| E-Mail-Versand | Ja | Amazon SES (EU-Region), Postmark, Brevo, Mailjet | EU-Verarbeitung, Bounce-Webhooks, SPF/DKIM/DMARC | `NotificationProvider` |
| SMS | Ja (Umfang F-FUN-5) | Twilio, Vonage, Brevo, LINK Mobility | Zustellung nach LU/FR/DE/BE, Absendername, Zustellberichte | `NotificationProvider` |
| WhatsApp | Später | Meta Cloud API über BSP | Vorlagen-Freigabe | `NotificationProvider` |
| Hosting Cloud | Ja | Hetzner, Scaleway, OVHcloud, AWS (eu-central-1), luxemburgische Rechenzentren | EU, verwaltetes PostgreSQL + Redis oder eigener Betrieb, Backups | Docker, IaC |
| Objektspeicher | Ja | S3-kompatibel beim Hoster | Verschlüsselung, Versionierung | S3-API |
| Backup-Ziel | Ja | **anderer** Anbieter als Primär-Hosting (S3-kompatibel) | getrennter Ort, Unveränderbarkeit (Object Lock) | Backup-Tooling |
| Monitoring Fehler | Ja | Sentry (EU-Region oder selbst gehostet), GlitchTip | Log-Redaktion, keine personenbezogenen Daten | – |
| Metriken/Uptime | Ja | Prometheus + Grafana, Uptime Kuma, Better Stack | Alarm an Owner/Manager | – |
| Bot-Schutz Widget | Ja | Cloudflare Turnstile, Friendly Captcha, hCaptcha | DSGVO-freundlich, barrierearm | `CaptchaVerifier` |
| Malware-Prüfung Uploads | Ja | ClamAV (selbst betrieben) | – | `FileScanner` |
| Wetter | Optional | MeteoLux, Open-Meteo | nur bei automatischer Terrassensteuerung | `WeatherProvider` |
| Reservierungsportale | Klärung | Reserve with Google, TheFork | Partnerprogramme, oft nur zertifizierte Anbieter | `ChannelIntegration` |
| Code-Hosting, CI/CD | Ja | GitHub, GitHub Actions | privat, Branch-Schutz, Secrets | – |
| App-Verteilung POS | Ja bei E-1 = RN | Apple Business/MDM, Google Play (privat), Expo EAS | interne Verteilung | – |
| Datenübernahme | Ja | Lightspeed K-Series API/Export, Zenchef Export | vollständige Exporte, Einwilligungsnachweise | `packages/integrations` |
| Hardware | Ja | ESC/POS-Netzwerkdrucker (z. B. Epson TM-Serie), Mini-PC + USV, Tablets, KDS-Bildschirme | siehe F-HW-* | – |

Kosten: Laufende Kosten (Hosting, SMS, E-Mail, Monitoring, Zahlungsgebühren) werden
nach Ihrer Anbieterwahl in einer eigenen Übersicht beziffert; ich nenne hier bewusst
keine Preise, da diese sich ändern und vertragsabhängig sind.
