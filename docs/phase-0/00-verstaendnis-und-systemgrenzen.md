# BOHO OS – Phase 0: Verständnis und Systemgrenzen

Stand: 2026-12-19 · Status: **Entwurf, wartet auf Freigabe des Betreibers**

## 1. Zusammenfassung meines Verständnisses

BOHO OS ist ein eigenständiges Restaurant-Betriebssystem für Restaurant BOHO
(Esch-sur-Alzette, Luxemburg, 142 Plätze in drei Bereichen). Es soll schrittweise
**Lightspeed Restaurant K-Series** (Kasse, Tischplan, Küchenbons, Berichte) und
**Zenchef** (Online-Reservierung, Gästekartei, Anzahlungen, Gutscheine,
Benachrichtigungen) ablösen.

Kernaussagen, die ich aus der Vorgabe ableite:

1. **Ein System, mehrere Oberflächen:** Backoffice (Web), POS (Tablet),
   Kitchen Display (Bildschirm), öffentliche Reservierungs-/Gutscheinseite (Web),
   alle auf einem gemeinsamen Cloud-Backend.
2. **Offline-Fähigkeit ist eine Architektur-Anforderung, keine Funktion.**
   Der Restaurantbetrieb (Bestellen, Bons, Barzahlung, Rechnung, Tisch schließen)
   muss ohne Internet weiterlaufen. Daraus folgt zwingend ein **lokaler Dienst im
   Restaurant** (`local-bridge`), der mehrere Geräte im LAN koordiniert, Drucker
   ansteuert und später mit der Cloud synchronisiert.
3. **Finanzdaten sind unveränderlich (append-only).** Korrekturen nur durch
   Storno, Gegenbuchung, Gutschrift. Rechnungsnummern eindeutig und lückenlos
   fortlaufend – auch im Offline-Fall.
4. **Keine Kartendaten** berühren unsere Server oder Geräte. Kartenzahlung nur
   über einen PCI-DSS-konformen Anbieter (Terminal- bzw. gehostete Zahlungsseite).
5. **Mandantenfähig von Tag 1** (tenantId überall, Tenant-Isolation), obwohl
   zunächst nur BOHO mit einem Standort betrieben wird.
6. **Konfigurierbar statt fest codiert:** Steuersätze, Texte (FR/DE/EN, im
   Widget zusätzlich LB), Nummernkreise, Vorlagen, Regeln.
7. **Strenges Vorgehen:** Phasen mit automatisierten Tests und Abnahmekriterien;
   keine Produktion ohne ausdrückliche Freigabe; Test und Produktion getrennt.

Mein ehrlicher Gesamteindruck: Der Umfang entspricht zwei ausgewachsenen
kommerziellen Produkten. Ein seriöser Weg ist nur über ein klar abgegrenztes
**MVP pro Phase** und einen **Parallelbetrieb** mit Lightspeed/Zenchef möglich,
bis jede Ablösung nachweislich funktioniert (siehe Risikoanalyse R1).

## 2. Systemgrenzen

### 2.1 Innerhalb von BOHO OS (wird entwickelt)

| Bereich | Inhalt |
|---|---|
| Kasse/POS | Tischplan, Bestellungen, Gänge, Modifier, Rechnungen, Teilen, Bargeld, Kassensitzung, Z-Bericht |
| Küche | Bon-Routing, Druckwarteschlange, ESC/POS, KDS |
| Zahlungen | Zahlungsabwicklung **als Orchestrierung** (Status, Zuordnung, Idempotenz) über Provider-Abstraktion |
| Reservierung | Services, Verfügbarkeit, Widget, Tischzuweisung, Warteliste, Walk-ins |
| CRM | Gästekartei, Einwilligungen, DSGVO-Funktionen |
| Gutscheine & Anzahlungen | Ledger-basiert, Online-Verkauf über Zahlungsanbieter |
| Gruppen/Events | Anfragen, Angebote mit Versionen, Produktionsliste |
| Lager/Rezepturen | Zutaten, Rezepte, Inventur, Wareneinsatz |
| Produktion | Aufgaben, Mise-en-place, Prognose |
| Mitarbeiter | Profile, Rollen, PIN, Zeiterfassung (ohne Lohnabrechnung) |
| Berichte & Export | Finanz-/Managementberichte, Fiduciaire-Export (CSV) |
| Betrieb | Audit-Log, Monitoring, Backups, Notfallbetrieb |

### 2.2 Außerhalb von BOHO OS (extern, nur angebunden)

| Bereich | Wer übernimmt | Schnittstelle |
|---|---|---|
| Kartendaten, Kartenautorisierung, 3-D Secure | PCI-konformer Zahlungsanbieter | `PaymentProvider`-Abstraktion, Webhooks |
| Kartenterminals (Hardware) | Zahlungsanbieter / Acquirer | Cloud- oder LAN-API des Anbieters |
| E-Mail- und SMS-Zustellung | Versanddienstleister | `NotificationProvider` |
| Finanzbuchhaltung, Jahresabschluss, MwSt.-Erklärung | Fiduciaire | CSV-Export (Format wird abgestimmt) |
| Lohnabrechnung | Bestehender Dienstleister | nicht im MVP |
| Hosting, Objektspeicher, DNS, TLS | Hosting-Anbieter | Infrastruktur |
| Bot-Schutz im Widget | Captcha-Anbieter | Widget |
| Wetterdaten (falls automatisiert) | Wetterdienst | optional, sonst manuell |

### 2.3 Ausdrücklich nicht im ersten Umfang (Vorschlag)

- Lieferdienst / Lieferplattformen (Uber Eats, Wolt …) – „spätere Erweiterung"
- WhatsApp-Benachrichtigungen – „später"
- Chargen und Haltbarkeit im Lager – „spätere Erweiterung"
- Lohnabrechnung – laut Vorgabe nicht im MVP
- Gäste-Selbstbestellung per QR am Tisch – nicht gefordert, daher nicht geplant
- Kundenbindungs-/Punkteprogramm – nicht gefordert, daher nicht geplant
- Reserve with Google / TheFork / andere Portale – **offene Frage**, nicht eingeplant

### 2.4 Abhängigkeit von bestehenden Systemen während der Übergangszeit

- Lightspeed K-Series und Zenchef bleiben produktiv, bis Phase 9 die Ablösung
  freigibt.
- Datenübernahme (Artikel, Gäste, zukünftige Reservierungen, offene Gutscheine)
  ist ein eigenes Arbeitspaket und muss je Quelle geklärt werden (Frage F-MIG-*).
