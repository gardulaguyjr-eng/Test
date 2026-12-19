# BOHO OS – Phase 0: Offene Fragen

Jede Frage hat eine ID, damit Antworten eindeutig zugeordnet werden können.
Wo sinnvoll, steht ein **Vorschlag**, der gilt, wenn Sie ihn bestätigen.
Fragen mit ⛔ blockieren Phase 1; die übrigen werden spätestens vor der
genannten Phase benötigt.

## A. Recht, Steuern, Fiskalisierung (mit Fiduciaire zu klären)

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-LEG-1 ⛔ | Gibt es zum geplanten Produktionsstart in Luxemburg eine Pflicht zu einer **zertifizierten/fiskalisierten Registrierkasse** (vergleichbar mit Belgien, Frankreich, Deutschland) oder ist eine solche angekündigt? | Mit Fiduciaire und ggf. AED schriftlich bestätigen. Architektur sieht eine austauschbare Fiskal-Schnittstelle vor. | Phase 1 (Architektur), spätestens Phase 3 |
| F-LEG-2 | Welche **Pflichtangaben** muss eine Rechnung/ein Kassenbeleg bei BOHO tragen (Firmenname, Adresse, MwSt.-Nr. LU…, RCS, Steueraufschlüsselung)? Ab welchem Betrag ist eine vollständige Rechnung mit Kundendaten nötig? | Fiduciaire liefert Musterbeleg. | Phase 3 |
| F-LEG-3 | Welche **MwSt.-Sätze** gelten für Speisen vor Ort, Take-away, alkoholfreie Getränke, alkoholische Getränke, Gutscheine (Einzweck/Mehrzweck), Raummiete, Service bei Events? | Sätze werden nur konfiguriert, nicht programmiert. Fiduciaire bestätigt die Zuordnung je Artikelkategorie. | Phase 2 (Artikel), Phase 3 |
| F-LEG-4 | **Rundungsregel** der Steuer: pro Position oder pro Steuersatz auf Rechnungssumme? | Bruttopreise sind führend; Steuer pro Steuersatz auf Rechnungssumme berechnen (üblich in der Gastronomie). Bestätigung nötig. | Phase 3 |
| F-LEG-5 | **Nummernkreise**: Ein Kreis pro Standort, oder getrennt nach Belegart (Rechnung, Gutschrift, Gutscheinverkauf, Anzahlungsquittung)? Ist ein **getrennter Offline-Kreis pro Gerät** (z. B. `BOHO-P02-000123`) zulässig, falls die lokale Bridge ausfällt? | Kreis pro Standort und Belegart, vergeben durch die lokale Bridge; Geräte-Notfallkreis nur nach Freigabe durch Fiduciaire. | Phase 3 |
| F-LEG-6 | **Aufbewahrungsfristen** für Rechnungen, Kassenberichte, Audit-Logs, Gästedaten, Reservierungsdaten? | Buchhaltungsrelevantes 10 Jahre (zu bestätigen); Gästedaten ohne Buchungsbezug nach 24 Monaten Inaktivität anonymisieren (zu bestätigen). | Phase 4 |
| F-LEG-7 | Ist **E-Rechnung** (z. B. Peppol/XML) für Firmenkunden erforderlich oder absehbar erforderlich? | Zunächst PDF; Datenmodell so anlegen, dass ein strukturiertes Format ergänzt werden kann. | Phase 3 |
| F-LEG-8 | Wie wird **Trinkgeld** steuerlich und arbeitsrechtlich behandelt (gehört es zum Umsatz, wird es an Mitarbeiter verteilt, Trinkgeld auf Karte)? | Trinkgeld separat erfassen, nicht im Umsatz, mit Mitarbeiterzuordnung. Verteilung außerhalb des Systems. | Phase 3 |
| F-LEG-9 | Gutscheine: **Gültigkeitsdauer**, Rückerstattbarkeit, Übertragbarkeit, Behandlung verfallener Restwerte? | Vom Betreiber festzulegen; System bildet Regeln konfigurierbar ab. | Phase 3 |
| F-LEG-10 | Gibt es einen **Datenschutzbeauftragten** bzw. eine bestehende Datenschutzerklärung und ein Verarbeitungsverzeichnis? | Bestehende Texte übernehmen und durch Ihren Berater prüfen lassen; ich liefere die technische Beschreibung. | Phase 4 |
| F-LEG-11 | Rechtsform, Firmenname, Adresse, MwSt.-Nummer, RCS-Nummer für Belege? | – | Phase 3 |

## B. Zahlungen

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-PAY-1 ⛔ | Welcher **Zahlungsanbieter/Acquirer** und welche **Kartenterminals** sind heute im Einsatz (Modell, Vertrag, Laufzeit)? Ist das Terminal heute in Lightspeed integriert oder eigenständig? | Anbieter wählen, der eine dokumentierte **Terminal-API (cloud oder LAN)** und Online-Zahlungen aus einer Hand bietet. | Phase 1 (Abstraktion), Phase 3 |
| F-PAY-2 | Sind Sie bereit, den Zahlungsanbieter zu wechseln, falls der aktuelle keine geeignete API hat? | Shortlist in `05-externe-anbieter.md`. | Phase 3 |
| F-PAY-3 | Welche Zahlungsmittel außer Karte: **Payconiq**, Restaurantschecks/Essensgutscheine (z. B. Sodexo/Pluxee, Edenred), Überweisung, Rechnung auf Firmenkonto? | – | Phase 3 |
| F-PAY-4 | Soll die **Kreditkartengarantie** (No-show) als Vorautorisierung, als gespeicherte Zahlungsmethode beim Anbieter (Tokenisierung, keine Kartendaten bei uns) oder gar nicht umgesetzt werden? | Tokenisierte Zahlungsmethode beim Anbieter + No-show-Gebühr mit klarer Einwilligung. | Phase 3/4 |
| F-PAY-5 | Soll das Terminal den Betrag **automatisch** vom POS bekommen (integriert) oder reicht zunächst **manuelle Eingabe** am Terminal mit Erfassung im POS (nicht integriert)? | MVP: halbintegriert über Anbieter-API; Fallback manuell. | Phase 3 |

## C. Hardware und Netzwerk im Restaurant

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-HW-1 ⛔ | Welche **Geräte** sind vorhanden: Anzahl und Modell der iPads/Android-Tablets, Kassen-Hauptgerät, Handgeräte für Service? | – | Phase 1 (Entscheidung PWA vs. App) |
| F-HW-2 ⛔ | Welche **Drucker** (Hersteller, Modell, Anschluss LAN/USB/Bluetooth) stehen wo (Bar, Küche, kalte Küche, Dessert, Pass, Kasse)? | ESC/POS-fähige Netzwerkdrucker (z. B. Epson TM-Serie). | Phase 2 |
| F-HW-3 | Gibt es eine **Kassenschublade** und wie wird sie geöffnet (über Bondrucker-Anschluss)? | Öffnung über Drucker-Impuls. | Phase 3 |
| F-HW-4 ⛔ | Ist ein **lokaler Mini-PC/Server** im Restaurant für die `local-bridge` akzeptabel (dauerhaft an, USV empfohlen)? | Ja, Pflichtbestandteil der Offline-Architektur. Ca. lüfterloser Mini-PC + kleine USV. | Phase 1 |
| F-HW-5 | Wie ist das **Netzwerk** aufgebaut (Router, WLAN-Abdeckung Terrasse/Garten, getrenntes Gäste-WLAN, Mobilfunk-Backup)? | Getrenntes Betriebs-WLAN/VLAN; optional LTE-Backup-Router. | Phase 2 |
| F-HW-6 | Wie viele **KDS-Bildschirme** an welchen Stationen? Touch oder Bump-Bar? | – | Phase 5 |
| F-HW-7 | Werden **Barcode-Scanner** genutzt? | Optional. | Phase 2 |

## D. Betrieb, Abläufe, Organisation

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-OPS-1 | **Öffnungszeiten**, Services (Mittag/Abend), Ruhetage, saisonale Terrassenzeiten? | – | Phase 4 |
| F-OPS-2 | Liste der **Tische, Kombinationen, Bereiche** (angekündigt). | Vorlage-Tabelle wird bereitgestellt. | Phase 2 |
| F-OPS-3 | Wie viele **Mitarbeiter** gleichzeitig, wie viele insgesamt? Wer erhält welche Rolle? | – | Phase 1 |
| F-OPS-4 | Läuft der **Geschäftstag** über Mitternacht hinaus? Wann ist der Tageswechsel (z. B. 05:00 Uhr)? | Geschäftstag-Grenze konfigurierbar, Standard 05:00 Europe/Luxembourg. | Phase 3 |
| F-OPS-5 | Eine gemeinsame **Kassenlade** oder Kellner-Portemonnaies (jeder Kellner rechnet selbst ab)? | Beides modellierbar; bitte aktuelle Praxis nennen. | Phase 3 |
| F-OPS-6 | Wird mit **Gängen** gearbeitet (Vorspeise/Haupt/Dessert, Abruf durch Service)? | Ja, konfigurierbar. | Phase 2 |
| F-OPS-7 | Gibt es **Happy Hour**, unterschiedliche Preise Terrasse/Innen, Mittagsmenüs? | – | Phase 2 |
| F-OPS-8 | Wie werden **wetterabhängige Außenbereiche** gesteuert: manueller Schalter durch Manager oder automatisch per Wetterprognose? | Manuell im MVP; automatischer Vorschlag später. | Phase 4 |
| F-OPS-9 | Gibt es **Experiences** (z. B. Brunch, Menü-Abende), die online buchbar sein sollen? | – | Phase 4 |

## E. Migration und Bestandssysteme

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-MIG-1 | Welche Daten sollen aus **Lightspeed K-Series** übernommen werden: Artikel, Kategorien, Modifier, Preise, Tischplan, historische Umsätze? | Artikelstamm und Tischplan übernehmen; historische Umsätze bleiben in Lightspeed (Export als Archiv). | Phase 2 |
| F-MIG-2 | Welche Daten aus **Zenchef**: Gästekartei, zukünftige Reservierungen, Einwilligungen, offene Gutscheine, Anzahlungen? Gibt es einen vollständigen Export (CSV/API)? | Gäste mit Einwilligungsnachweis, zukünftige Reservierungen, offene Gutscheine mit Restwert. | Phase 4 |
| F-MIG-3 | Bis wann laufen die **Verträge** mit Lightspeed und Zenchef (Kündigungsfristen)? | Zeitplan an Vertragsenden ausrichten, mit Puffer. | Phase 0 |
| F-MIG-4 | Ist BOHO bei **Reservierungsportalen** gelistet (Google Reserve über Zenchef, TheFork, Instagram-Buchung)? Müssen diese Kanäle erhalten bleiben? | Klären, da manche Kanäle nur über zertifizierte Partner laufen. | Phase 4 |
| F-MIG-5 | Gibt es bestehende **Gutscheine** mit Codes, die weiterhin einlösbar sein müssen? | Import mit Original-Code und Eröffnungsbuchung im Ledger. | Phase 3 |
| F-MIG-6 | Existiert eine **Webseite** (welches CMS), in die das Widget eingebettet werden soll? Domain? | Widget als eigene Subdomain + Einbettungsskript. | Phase 4 |

## F. Technik, Hosting, Entwicklung

| ID | Frage | Vorschlag | Benötigt bis |
|---|---|---|---|
| F-TEC-1 ⛔ | **POS-Technologie**: installierbare PWA oder React-Native-App? (siehe Architektur, Entscheidung E-1) | React Native (Expo) für POS; KDS als Web-App. | Phase 1 |
| F-TEC-2 ⛔ | **Hosting**: Anforderungen an Datenstandort (EU, Luxemburg)? Bevorzugter Anbieter? Budget? | EU-Hosting (z. B. Hetzner/Scaleway/OVH oder luxemburgischer Anbieter), verwaltetes PostgreSQL. | Phase 1 |
| F-TEC-3 ⛔ | Wer betreibt das System technisch langfristig (Updates, Monitoring, Bereitschaft)? Gibt es einen IT-Dienstleister? | Muss vor Phase 9 geklärt sein; Betriebsdokumentation wird geliefert. | Phase 1 (Planung) |
| F-TEC-4 | Darf ich in diesem Repository (`gardulaguyjr-eng/Test`) die Monorepo-Struktur anlegen, oder soll ein eigenes Repository `boho-os` entstehen? | Eigenes privates Repository `boho-os`. | Phase 1 |
| F-TEC-5 | Welche **Domains** stehen zur Verfügung (z. B. `boho.lu`, `book.boho.lu`, `admin.boho.lu`)? | – | Phase 1 |
| F-TEC-6 | Gewünschtes **Monitoring/Alarmierung**: E-Mail, SMS, Push? An wen (Owner, Manager)? | E-Mail + SMS an Owner und diensthabenden Manager. | Phase 1 |
| F-TEC-7 | Soll ich den in Ihrem Konto eingerichteten **Lightspeed-K-Series-Connector** zur Analyse des bestehenden Artikelstamms nutzen dürfen (nur lesend)? Er war in dieser Sitzung nicht erreichbar. | Nur lesend, nur nach Ihrer Freigabe. | Phase 2 |

## G. Fachliche Details (vor der jeweiligen Phase)

| ID | Frage | Benötigt bis |
|---|---|---|
| F-FUN-1 | Rabatte: Welche Arten (Prozent, Betrag, Artikel, Rechnung, Personal, Einladung/„offert")? Obergrenzen je Rolle? | Phase 2 |
| F-FUN-2 | Personalessen: Über Kasse gebucht (0 € oder Personalpreis) oder nur im Lager? | Phase 2/6 |
| F-FUN-3 | Anzahlungsregeln: ab wie vielen Personen, welche Tage, welche Beträge, welche Stornofristen? | Phase 3 |
| F-FUN-4 | Reservierung: Intervalle, Aufenthaltsdauer je Gruppengröße, max. Gruppengröße online, Vorlauf, Überbuchung? | Phase 4 |
| F-FUN-5 | Welche Benachrichtigungen per SMS (Kosten) und welche per E-Mail? | Phase 4 |
| F-FUN-6 | Gruppen: Gibt es Vorlagen für Angebote, Menüvorschläge, Getränkepauschalen? | Phase 5 |
| F-FUN-7 | Lager: Welche Lieferanten, wie wird heute bestellt, gibt es Inventurlisten? | Phase 6 |
| F-FUN-8 | Zeiterfassung: Ist eine gesetzeskonforme Arbeitszeiterfassung gefordert, oder reicht Kassen-Login/-Logout? | Phase 1/5 |
| F-FUN-9 | Allergene: Die 14 EU-Hauptallergene als Basis – zusätzliche eigene Kennzeichnungen (vegan, vegetarisch, scharf)? | Phase 2 |
