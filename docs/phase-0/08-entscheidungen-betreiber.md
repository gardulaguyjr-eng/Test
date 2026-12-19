# BOHO OS – Phase 0: Entscheidungen des Betreibers

Bitte je Zeile eine Wahl treffen (oder „Vorschlag übernehmen"). ⛔ = vor Phase 1 nötig.

## Strategie

| ID | Entscheidung | Optionen | Vorschlag |
|---|---|---|---|
| D-1 ⛔ | Freigabe des Gesamtumfangs und der Phasenreihenfolge | wie vorgegeben / angepasst | Wie vorgegeben, mit Option D-2 |
| D-2 ⛔ | Was wird **zuerst produktiv** abgelöst? | (a) Kasse/Lightspeed zuerst · (b) Reservierung/Zenchef zuerst · (c) beides zum Schluss gemeinsam | (b) prüfen: geringeres Risiko, früher Nutzen; erfordert Umstellung der Phasen 3/4. Sonst (c) wie vorgegeben |
| D-3 | Dauer des Parallelbetriebs | 2 / 4 / 8 Wochen | mind. 4 Wochen, inkl. eines vollen Monatsabschlusses |
| D-4 ⛔ | Team und Budget: Wer entwickelt mit (nur KI-gestützt + Sie, externe Entwickler, Agentur)? | – | Mindestens eine verantwortliche menschliche Person für Code-Review und Betrieb |

## Technik

| ID | Entscheidung | Optionen | Vorschlag |
|---|---|---|---|
| E-1 ⛔ | POS-Technologie | React Native (Expo) / PWA | React Native (Expo) |
| E-2 ⛔ | Lokaler Mini-PC als `local-bridge` | ja / nein | ja (Voraussetzung für Offline-Ziele) |
| E-3 | Sync-Konzept Ereignis-Outbox | ja / anderes | ja |
| E-4 | Tenant-Isolation mit RLS zusätzlich zu App-Filter | ja / nein | ja |
| E-5 | Audit-Hash-Kette | ja / nein | ja |
| E-6 | Kartenzahlung semi-integriert | ja / nur manuell / voll integriert | semi-integriert |
| E-7 | Fiskal-Schnittstelle vorsehen | ja / nein | ja |
| D-5 ⛔ | Hosting-Anbieter und Datenstandort | EU-Anbieter / LU-Anbieter / Hyperscaler | EU, verwaltete Datenbank, Backups bei zweitem Anbieter |
| D-6 ⛔ | Repository | dieses Repo / neues privates Repo `boho-os` | neues privates Repo |
| D-7 | Domains und Subdomains | – | `book.`, `admin.`, `api.` unter Ihrer Domain |
| D-8 | Monitoring-Empfänger und Kanäle | – | Owner + diensthabender Manager per E-Mail/SMS |
| D-9 | RTO/RPO (maximale Ausfallzeit / maximaler Datenverlust Cloud) | z. B. 4 h / 15 min | 4 h / 15 min (Restaurantbetrieb läuft dank Bridge weiter) |

## Finanzen, Recht (mit Fiduciaire)

| ID | Entscheidung | Vorschlag |
|---|---|---|
| D-10 ⛔ | Fiskalisierungspflicht geklärt (F-LEG-1) | schriftliche Auskunft Fiduciaire |
| D-11 | Steuersätze und Zuordnung je Kategorie | Fiduciaire liefert Tabelle |
| D-12 | Rundung pro Rechnung je Steuersatz | ja (zu bestätigen) |
| D-13 | Nummernkreise je Standort und Belegart; Notfall-Gerätekreis | ja / Notfall nur mit Freigabe |
| D-14 | Geschäftstag-Grenze | 05:00 Uhr |
| D-15 | Trinkgeld-Behandlung | separat, nicht Umsatz |
| D-16 | Zahlungsanbieter (Terminal + online) | nach Prüfung der Shortlist |
| D-17 | Kreditkartengarantie / No-show-Gebühr | tokenisierte Methode beim Anbieter, Gebühr nur mit Einwilligung |
| D-18 | Gutscheinregeln (Gültigkeit, Erstattung, Übertragung, Verfall) | Vorgabe durch Sie |
| D-19 | Offline-Einlösung von Gutscheinen erlaubt? | nur gegen Bridge, Limit z. B. 200 € |
| D-20 | Kassenpraxis: gemeinsame Kasse oder Kellner-Portemonnaie | aktuelle Praxis abbilden |

## Betrieb und Gäste

| ID | Entscheidung | Vorschlag |
|---|---|---|
| D-21 | Welche Benachrichtigungen per SMS (kostenpflichtig) | Erinnerung + Wartelistenangebot per SMS, Rest E-Mail |
| D-22 | Aufbewahrung/Anonymisierung Gästedaten | 24 Monate Inaktivität (zu bestätigen) |
| D-23 | Wer darf Allergien/Gesundheitsdaten sehen | SERVICE, HOST, KITCHEN, MANAGER, OWNER – nur bei Bezug zur aktuellen Reservierung/Bestellung |
| D-24 | Rabattgrenzen je Rolle | SERVICE max. 10 %, MANAGER unbegrenzt (Beispiel) |
| D-25 | Terrassensteuerung | manuell |
| D-26 | Datenübernahme-Umfang Lightspeed/Zenchef | Artikel, Tischplan, Gäste mit Einwilligung, zukünftige Reservierungen, offene Gutscheine |
| D-27 | Reservierungsportale behalten (Google, TheFork …) | Klärung F-MIG-4 |
| D-28 | Darf der Lightspeed-Connector lesend zur Analyse genutzt werden | nur auf Ihre ausdrückliche Freigabe |
