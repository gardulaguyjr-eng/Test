# BOHO OS – Phase 0: Funktionsmatrix

Legende

- **Prio:** M = Muss für Ablösung, S = Soll (in der Phase, aber nicht blockierend), L = Später/Erweiterung
- **Off:** ● = muss offline funktionieren, ◐ = offline eingeschränkt (lesend/zwischengespeichert), ○ = nur online
- **UI:** A = admin-web, P = POS, K = kitchen-display, R = reservation-web, B = local-bridge, J = Hintergrundjob
- **Ersetzt:** LS = Lightspeed K-Series, ZC = Zenchef, — = neu

## 1. Plattform, Sicherheit, Mandanten (Phase 1)

| Funktion | Prio | Phase | Off | UI | Ersetzt | Extern |
|---|---|---|---|---|---|---|
| Mandanten, Standorte, Konfiguration je Mandant | M | 1 | ◐ | A | — | – |
| Tenant-Isolation (App + DB-Row-Level-Security) | M | 1 | – | – | — | – |
| Benutzer, Passwort-Login (Argon2id) | M | 1 | ○ | A | LS/ZC | – |
| Access-/Refresh-Token mit Rotation, Sitzungswiderruf | M | 1 | ○ | A,P | — | – |
| 2FA (TOTP) für Owner/Manager | M | 1 | ○ | A | — | – |
| Geräte-Registrierung, -Widerruf, Gerätezertifikat/-schlüssel | M | 1 | ◐ | A,P,K | LS | – |
| PIN-Wechsel am Gerät (bereits autorisiertes Gerät) | M | 1 | ● | P | LS | – |
| Sperre nach Fehlversuchen, Rate Limiting | M | 1 | ● | alle | — | – |
| Rollen (9 Standardrollen) + granulare Permissions | M | 1 | ● | A | LS | – |
| Audit-Log (unveränderlich, Hash-Kette) | M | 1 | ● | alle | — | – |
| Übersetzungen FR/DE/EN (+LB Widget) | M | 1 | ● | alle | — | – |
| CI/CD, Testumgebungen, Migrationen | M | 1 | – | – | — | GitHub Actions |

## 2. Artikel und Menüs (Phase 2)

| Funktion | Prio | Phase | Off | UI | Ersetzt | Extern |
|---|---|---|---|---|---|---|
| Kategorien, Unterkategorien | M | 2 | ● (Cache) | A,P | LS | – |
| Artikel, Varianten, SKU, Barcode | M | 2 | ● | A,P | LS | – |
| Modifiergruppen (Pflicht, Min/Max, Aufpreis, Garstufe, Beilagenwechsel) | M | 2 | ● | A,P | LS | – |
| Menüs/Combos mit automatischer Preisberechnung | M | 2 | ● | A,P | LS | – |
| Allergene (14 EU) + Zusatzkennzeichnung | M | 2 | ● | A,P,K,R | LS | – |
| Steuerklasse je Artikel und Verkaufsart (vor Ort/Take-away) | M | 2 | ● | A | LS | – |
| Preislisten je Verkaufsbereich, Zeitraum (Happy Hour) | M | 2 | ● | A,P | LS | – |
| Verfügbarkeit, zeitabhängig, „ausverkauft" (live auf allen Geräten) | M | 2 | ● | A,P | LS | – |
| Produktionsstation, Druckerzuordnung, Bonname | M | 2 | ● | A | LS | – |
| Einkaufspreis, Änderungsverlauf | S | 2 | ○ | A | LS | – |
| Import/Export CSV/XLSX | S | 2 | ○ | A | — | – |
| Rezeptur-Verknüpfung | L | 6 | ○ | A | — | – |

## 3. Räume, Tische, POS-Bestellungen (Phase 2)

| Funktion | Prio | Phase | Off | UI | Ersetzt |
|---|---|---|---|---|---|
| Räume/Bereiche, grafischer Tischplan-Editor (Form, Größe, Plätze) | M | 2 | ◐ | A | LS |
| Tischstatus frei/belegt/reserviert/zu reinigen, Echtzeit | M | 2 | ● (LAN) | P | LS |
| Tische zusammenlegen/trennen, Bestellung verschieben | M | 2 | ● | P | LS |
| Tisch-, Theken-, Take-away-Bestellung | M | 2 | ● | P | LS |
| Artikel hinzufügen, Menge ändern, entfernen (vor Senden) | M | 2 | ● | P | LS |
| Storno nach Senden (mit Grund, Berechtigung) | M | 2 | ● | P | LS |
| Freitext, Küchenhinweis, offene Artikel (Preis manuell mit Recht) | M | 2 | ● | P | LS |
| Sitzplatz- und Gangzuordnung, Gang abrufen, Artikel halten | M | 2 | ● | P | LS |
| Erneut senden, Retoure | M | 2 | ● | P | LS |
| Gästezahl, Sitzplätze einzeln | M | 2 | ● | P | LS |
| Schutz gegen Doppelbuchung (Idempotenz-Schlüssel je Aktion) | M | 2 | ● | P,B | — |
| Gleichzeitige Bearbeitung desselben Tisches (Konfliktanzeige) | M | 2 | ● | P,B | LS |
| Lieferung | L | – | – | P | — |

## 4. Küchenbons und Druck (Phase 2)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| Stationen (Küche, kalte Küche, Bar, Dessert, Pass) | M | 2 | ● | A |
| Routing pro Artikel → Station → Drucker, Fallback-Drucker | M | 2 | ● | B |
| Sammelbon / Einzelbon | M | 2 | ● | B |
| Bon-Inhalt: Tisch, Gäste, Mitarbeiter, Zeit, Gang, Modifier, Allergie hervorgehoben | M | 2 | ● | B |
| Kennzeichnung Nachsendung / Storno / Nachdruck | M | 2 | ● | B |
| Druckwarteschlange, Status, Wiederholung, Testseite | M | 2 | ● | B,A |
| ESC/POS über TCP (Port 9100) | M | 2 | ● | B |

## 5. Rechnungen, Zahlungen, Bargeld (Phase 3)

| Funktion | Prio | Phase | Off | UI | Ersetzt | Extern |
|---|---|---|---|---|---|---|
| Zwischenrechnung (kein fiskalischer Beleg, gekennzeichnet) | M | 3 | ● | P | LS | – |
| Endgültige Rechnung, fortlaufende Nummer je Kreis | M | 3 | ● | P,B | LS | – |
| Teilen: nach Sitzplatz, Artikel, gleichmäßig, Betrag | M | 3 | ● | P | LS | – |
| Mehrere Zahlungsarten, Teilzahlung, Restbetrag, Trinkgeld | M | 3 | ● (bar) / ○ (Karte*) | P | LS | Zahlungsanbieter |
| Barzahlung | M | 3 | ● | P | LS | – |
| Kartenzahlung über Terminal | M | 3 | ○* | P | LS | Zahlungsanbieter |
| Gutschein-/Anzahlungs-Einlösung | M | 3 | ◐ (nur gegen Bridge) | P | ZC | – |
| Überweisung, externe Zahlung | S | 3 | ● | P,A | LS | – |
| Firmenrechnung mit Kundenadresse | M | 3 | ● | P,A | LS | – |
| PDF, Druck, E-Mail-Versand | M | 3 | ● Druck / ○ E-Mail (Warteschlange) | P,J | LS | E-Mail |
| Storno, Gutschrift, Gegenbuchung, Rückerstattung | M | 3 | ● | P,A | LS | Zahlungsanbieter |
| Duplikat mit Kennzeichnung | M | 3 | ● | P,A | LS | – |
| Unveränderbares Rechnungsarchiv | M | 3 | – | A | LS | – |
| Kassensitzung öffnen/schließen, Anfangsbestand, Ein-/Auszahlungen | M | 3 | ● | P | LS | – |
| Zählprotokoll, Differenz, Z-Bericht, Nachdruck | M | 3 | ● | P,A | LS | – |
| Tagesabschluss | M | 3 | ● | P,A | LS | – |
| Steuerzusammenfassung, Steuerexport | M | 3 | ○ | A | LS | – |

\* Karte offline: nur möglich, wenn das Terminal selbst offline autorisieren kann
(Anbieterabhängig). Sonst ist Karte offline **nicht** verfügbar – siehe Risiko R5.

## 6. Gutscheine und Anzahlungen (Phase 3)

| Funktion | Prio | Phase | Off | UI | Ersetzt | Extern |
|---|---|---|---|---|---|---|
| Gutschein-Ledger (jede Änderung = Buchung) | M | 3 | ◐ | A,P | ZC/LS | – |
| Code + QR, PDF, E-Mail | M | 3 | ○ | A,R,J | ZC | E-Mail |
| Verkauf im Restaurant | M | 3 | ● | P | LS | – |
| Verkauf online (fester/freier Wert, Käufer, Empfänger, Nachricht) | M | 3 | ○ | R | ZC | Zahlungsanbieter |
| Teil-/Volleinlösung, Restwert, Storno, Verlängerung, Erstattung | M | 3 | ◐ | P,A | ZC | – |
| Missbrauchsschutz (Rate Limit, Code-Entropie, Sperre) | M | 3 | – | R,P | — | – |
| Anzahlungsregeln (Personen, Tage, Experience, fix/pro Person/voll) | M | 3/4 | ○ | A | ZC | – |
| Zahlungsfrist, automatische Zuordnung, Verrechnung auf Rechnung | M | 3/4 | ◐ | P,J | ZC | Zahlungsanbieter |
| Teil-/Vollerstattung, Verfall, No-show-Gebühr | M | 3/4 | ○ | A | ZC | Zahlungsanbieter |

## 7. Berichte (Phase 3, erweitert in 4–6)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| Tagesumsatz, Zeitraum, Raum, Tisch, Mitarbeiter, Artikel, Kategorie, Zahlungsart | M | 3 | ◐ (Tagesbericht lokal) | A,P |
| Steuerbericht, Trinkgeld, Rabatte, Stornos, Rückerstattungen, Kassendifferenzen | M | 3 | ○ | A |
| Gästezahl, Durchschnittsbon, Umsatz/Gast, Tischumschlag | M | 3 | ○ | A |
| Gutscheinverbindlichkeit, Anzahlungen | M | 3 | ○ | A |
| Reservierungsauslastung, No-show-Quote, Quellen | M | 4 | ○ | A |
| Wareneinsatz, Deckungsbeitrag | M | 6 | ○ | A |
| Export CSV, XLSX, PDF | M | 3 | ○ | A |
| Fiduciaire-Export (konfigurierbar, dokumentiert) | M | 8 (Basis 3) | ○ | A |

## 8. Reservierung und Gäste (Phase 4)

| Funktion | Prio | Phase | Off | UI | Ersetzt | Extern |
|---|---|---|---|---|---|---|
| Öffnungszeiten, Schließtage, Services, Kapazitäten, Intervalle, Dauer | M | 4 | ◐ | A | ZC | – |
| Vorlauf, Buchungsschluss, Überbuchung, Sperrzeiten, manuelle Blockierung | M | 4 | ○ | A | ZC | – |
| Wetterabhängige Bereiche (Schalter) | M | 4 | ◐ | A,P | ZC | (Wetter optional) |
| Widget: mobil, FR/DE/EN/LB, Bereichswunsch, Allergien, Einwilligungen | M | 4 | ○ | R | ZC | Captcha |
| Experiences, Anzahlung im Widget | S | 4 | ○ | R | ZC | Zahlungsanbieter |
| Bestätigung, Änderungs-/Stornolink, ICS-Datei | M | 4 | ○ | R,J | ZC | E-Mail/SMS |
| Kalender-, Tages-, Serviceansicht, Tischplan mit Drag-and-drop | M | 4 | ◐ (lokale Kopie heutiger Reservierungen) | A,P | ZC | – |
| Automatische Tischzuweisung (Vorschlag) | M | 4 | ○ | A,P | ZC | – |
| Status: angekommen, teilweise, gesetzt, abgeschlossen, storniert, No-show, verspätet | M | 4 | ● (heute) | P | ZC | – |
| Warteliste, Walk-in | M | 4 | ● Walk-in / ○ Warteliste-Angebot | P | ZC | SMS |
| Notizen, Tags, Historie, Duplikaterkennung | M | 4 | ◐ | A,P | ZC | – |
| Gästekartei inkl. Statistiken, Lieblingsartikel, bevorzugte Tische | M | 4 | ◐ | A,P | ZC | – |
| Einwilligungen + Nachweis + Widerruf | M | 4 | ○ | A,R | ZC | – |
| Dubletten zusammenführen, Export, Anonymisierung, Löschanfrage | M | 4 | ○ | A | ZC | – |
| Sensible Felder (Allergien/Gesundheit) nur mit `guest.sensitive.view` | M | 4 | ● | alle | — | – |
| Benachrichtigungen (Vorlagen versioniert, mehrsprachig, Vorschau, Testversand) | M | 4 | ○ | A,J | ZC | E-Mail/SMS |
| Portale (Google, TheFork …) | L | ? | ○ | – | ZC | offene Frage |

## 9. KDS, Gruppen, Events, Produktion (Phase 5)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| KDS: Stationen, offene Bons, Timer, Farbstufen, Gänge | M | 5 | ● (LAN) | K |
| KDS: Artikel-/Bonstatus in Arbeit/bereit/serviert, Storno, Nachsendung, Allergie, Ton | M | 5 | ● | K |
| KDS: Wiederherstellung nach Verbindungsabbruch, Sync mit Service | M | 5 | ● | K,B |
| Gruppenanfrage, Kundendaten, Erwachsene/Kinder, Räume, Privatveranstaltung | M | 5 | ○ | A,R |
| Mindestumsatz, Raummiete, Menüvorschläge, Getränkepauschalen, Auswahl pro Gast | M | 5 | ○ | A |
| Angebot mit Versionen, digitale Annahme, Fristen, Anzahlungen | M | 5 | ○ | A,R |
| Produktionsliste, Servicebriefing, Tischplan, Abschlussrechnung, Nachkalkulation | M | 5 | ○ | A |
| PDF/XLSX-Export | M | 5 | ○ | A |
| Produktionsaufgaben, Station, Menge, Fälligkeit, Verantwortlicher, Status | M | 5 | ◐ | A, Tablet |
| Prognose aus Reservierungen/Events, Rezeptskalierung | S | 5/6 | ○ | A |
| Mise-en-place, Auftau-, Sous-vide-Plan, Regenerationshinweise, Druckansicht | S | 5 | ◐ | A, Tablet |

## 10. Lager und Rezepturen (Phase 6)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| Zutaten, Einheiten, Umrechnungen | M | 6 | ○ | A |
| Lieferanten, Einkaufspreise, Preisverlauf | M | 6 | ○ | A |
| Wareneingang, Lagerorte, Mindestbestand | M | 6 | ○ | A |
| Inventur (Tablet-Zählung), Schwund, Bruch, Personalessen | M | 6 | ◐ | A |
| Rezepturen, Unterrezepturen, Portionen, Garverlust, Produktionsverlust | M | 6 | ○ | A |
| Theoretischer vs. tatsächlicher Verbrauch, Wareneinsatz, Deckungsbeitrag | M | 6 | ○ | A |
| Bestellvorschläge, Lieferantenbestellungen | S | 6 | ○ | A |
| CSV/XLSX-Import | S | 6 | ○ | A |
| Chargen, Haltbarkeit | L | – | ○ | A |

## 11. Mitarbeiter (verteilt: 1, 3, 5)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| Profil, Rollen, Rechte, PIN, aktiv/inaktiv | M | 1 | ● (PIN) | A,P |
| Arbeitsbeginn/-ende, Pause, Schicht | S | 5 | ● | P |
| Umsatz, Stornos, Rabatte, Kassendifferenzen je Mitarbeiter | M | 3 | ○ | A |
| Audit-Auswertung je Mitarbeiter | M | 3 | ○ | A |
| Lohnabrechnung | L | – | – | – |

## 12. Offline, Sync, Betrieb (Fundament ab 1–2, gehärtet in 7–8)

| Funktion | Prio | Phase | Off | UI |
|---|---|---|---|---|
| Lokale Bridge als LAN-Hub (Daten, Nummernvergabe, Druck, Echtzeit) | M | 2 (Basis), 7 (gehärtet) | ● | B |
| Geräte-Offline-Speicher (SQLite) + Outbox | M | 2/7 | ● | P,K |
| Idempotente Synchronisation Bridge ↔ Cloud, Konfliktkontrolle | M | 2/7 | – | B,J |
| Notfallmodus bei Ausfall der Bridge (Einzelgerät) | M | 7 | ● | P |
| Monitoring, Alarmierung | M | 1 (Basis), 8 | – | J |
| Backups verschlüsselt + getestete Wiederherstellung | M | 1 (Basis), 8 | – | J |
| Sicherheitsprüfung, Lasttests | M | 8 | – | – |
