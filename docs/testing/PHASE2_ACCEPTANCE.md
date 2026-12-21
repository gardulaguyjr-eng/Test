# Manueller Abnahmeplan – Phase 2 „Artikel, Tische, POS, Bridge, Küchenbons, Druck“

Ergänzt die automatisierte Abnahme (`pnpm test:acceptance --phase 2`). Alle Schritte nutzen nur das
fiktive Testrestaurant (Seed bzw. Demo-Bridge). **Keine echten BOHO-Daten, keine echten Umsätze.**

Durchführung: eine Person, die nicht entwickelt hat (Vier-Augen-Prinzip). Abschnitte A–G ca. 3 Stunden am
Rechner; Abschnitte H und I vor Ort mit der Hardware des Restaurants. Je Schritt „Bestanden / Nicht
bestanden / Bemerkung“ eintragen. Phase 2 gilt erst als abgenommen, wenn alle Schritte bestanden sind
oder eine Abweichung ausdrücklich akzeptiert wurde.

Die Spalte „Kriterium“ verweist auf die Abnahmekriterien der Phase 2 in `docs/ROADMAP.md`.

## Vorbereitung

- Rechner nach `docs/operations/LOCAL_SETUP.md` eingerichtet (Docker, Node 22, pnpm), Phase-1-Abnahme bestanden.
- `pnpm build` ausgeführt.
- **Demo-Bridge mit Kassen-App** in einem eigenen Terminal:
  ```sh
  DEMO_PRINT_DIR=/tmp/boho-bons pnpm --filter @boho/local-bridge demo
  ```
  Kassen-App: `http://localhost:8443/`, Kopplungscode `DEMO-0001`, PINs: Anna 2580, Ben 1397, Chef 8642 (Manager).
  Gedruckte Bons erscheinen als Textdateien in `/tmp/boho-bons`. Eine leere Datei
  `/tmp/boho-bons/OFFLINE-Cuisine` schaltet den Küchendrucker „aus“, Löschen schaltet ihn wieder ein.
- „Zwei Tablets“ = zwei Browserfenster mit **getrennten Profilen** (z. B. normales und privates Fenster)
  in Tablet-Größe (Entwicklerwerkzeuge → Gerätemodus, 1180 × 820).
- Backoffice: `http://localhost:3000`, Anmeldung als `owner@demo-bistro.example.com`.

## A. Automatisierte Abnahme und CI

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| A-01 | `pnpm test:acceptance --phase 2` ausführen. | „Alle automatisierten Abnahmetests bestanden“. | TST-050 | alle | |
| A-02 | Letzten CI-Lauf öffnen. | „verify“, „Secret-Scan“, „Container-Images“ grün; im Image-Job „Rauchtest Bridge-Image“ grün. | OPS-003, TST-052 | | |
| A-03 | `docs/testing/traceability.md` öffnen. | „0 ohne Nachweis“ für Phase ≤ 2; 5 Stichproben: genannter Test existiert und prüft das Behauptete. | TST-001, TST-002 | | |
| A-04 | Ausgabe des Gesamttests ansehen: `pnpm --filter @boho/api exec vitest run -c vitest.integration.config.ts bridge-chaos --silent=false`. | Zeile „Störungen …“ mit verlorenen, doppelten und verspäteten Anfragen; alle 5 Tests grün. | OFF-022, TST-010, TST-011 | 2, 3 | |

## B. Katalog und Preise (Backoffice)

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| B-01 | Katalog → Artikel „Test-Burger“ mit Allergenen Gluten und Milch, Steuerklasse Speisen, Preis 18,50 € anlegen; Übersetzungen FR/DE/EN ausfüllen. | Gespeichert; Hinweis auf fehlende Übersetzung verschwindet nach dem Ausfüllen. | CAT-002, CAT-003, CAT-008, I18N-004 | | |
| B-02 | Modifiergruppe „Garstufe“ (Pflicht, genau 1) und „Extras“ (0–2, Käse +1,50 €) zuordnen. | Gespeichert; ungültige Grenzen (min > max) werden abgelehnt. | CAT-004, CAT-005 | | |
| B-03 | Preis auf 19,00 € ändern; Audit-Log öffnen. | Eintrag Preisänderung mit altem und neuem Wert, Benutzer und Zeit. | CAT-014, AUD-004 | | |
| B-04 | Artikel als „ausverkauft“ markieren, Kassen-App neu laden (Demo-Bridge: Artikel „Tarte Démo“). | Artikel an der Kasse gesperrt. | CAT-012 | | |
| B-05 | Katalog exportieren (XLSX), in der Datei einen Preis ändern und eine Zeile mit fehlender Steuerklasse anlegen, wieder importieren. | Vorschau zeigt Änderung und Fehlerzeile mit Grund; Übernahme erst nach Bestätigung, fehlerhafte Zeile nicht übernommen. | MIG-001, MIG-002, MIG-007, MIG-008 | | |
| B-06 | Artikelbild hochladen: ein JPEG, dann eine umbenannte Textdatei `bild.jpg`. | JPEG angenommen; Textdatei abgelehnt. | SEC-011 | | |
| B-07 | Artikelsuche „burger“ im Backoffice. | Treffer sofort (< 0,5 s gefühlt). | NFR-004 | | |

## C. Tischplan (Backoffice)

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| C-01 | Tischplan → Bereich „Saal“: Tisch verschieben, Form und Plätze ändern, speichern. | Gespeichert; nach Neuladen unverändert. | TBL-001…003 | | |
| C-02 | Kombination aus zwei Tischen anlegen. | Gespeichert, Plätze werden addiert angezeigt. | TBL-004 | | |
| C-03 | Produktionsstation „Küche“ mit Drucker und Ersatzdrucker verbinden; einen Ersatzdrucker-Kreis versuchen (A→B→A). | Zuordnung gespeichert; Kreis wird abgelehnt. | PRT-004, PRT-006 | | |

## D. Kasse mit zwei Tablets (Demo-Bridge)

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| D-01 | Tablet 1 mit `DEMO-0001` koppeln, Anna meldet sich an. Tablet 2 koppeln, Ben meldet sich an. | Beide zeigen den Tischplan; Statusleiste „Bridge verbunden“, Name der Person. | AUTH-011, AUTH-013, OFF-010, POS-023 | 1 | |
| D-02 | Tablet 1: Tisch 1 öffnen, Bier (Getränk), Burger mit Garstufe und Käse (Gang Hauptgang); beim Burger „Halten“ tippen. | Positionen mit Preis; „Hinzufügen“ erst nach Pflichtauswahl aktiv; Summe stimmt; Burger als gehalten markiert. | POS-003…007, CAT-005 | 1 | |
| D-03 | Tablet 2 beobachten. | Tisch 1 „belegt“ mit Betrag **innerhalb ca. 1 s**. | ARC-006 | 1 | |
| D-04 | Tablet 1: „An die Küche senden“ zweimal schnell tippen. | Genau ein Getränkebon im Bon-Ordner (`*-Bar.txt`); Burger gehalten (kein Küchenbon). | POS-016, NFR-007, PRT-005 | 3 | |
| D-05 | Tablet 1: Gang „Hauptgang abrufen“. | Küchenbon mit Burger, Garstufe, Käse; **Allergene deutlich hervorgehoben**; Tisch, Gäste, Mitarbeiter, Zeit, Gang. | POS-012, PRT-007…010 | 1, 5 | |
| D-06 | Tablet 1: gesendeten Burger stornieren (Grund eingeben). | Ist eine Freigabe nötig (Rolle/Frist), erscheint der Freigabe-Dialog; falsche PIN abgelehnt, Chef gibt mit PIN frei. Küchenbon mit Kennzeichnung „ANNULATION“. Ohne Freigabe kein Storno. | POS-009, PERM-005, PRT-011 | 1 | |
| D-07 | Tablet 1 und Tablet 2 gleichzeitig am selben Tisch je eine Position hinzufügen. | Beide Positionen vorhanden; keine geht verloren; beide Tablets zeigen denselben Stand. | OFF-008, ARC-006 | 3 | |
| D-08 | Anna abmelden, Ben meldet sich am selben Tablet an. | Wechsel per PIN ohne neues Koppeln; falsche PIN wird abgelehnt, nach 5 Fehlversuchen Sperre. | POS-017, AUTH-013, AUTH-016 | | |
| D-09 | 2 Minuten nichts tun (Demo: Abmeldung nach 5 Minuten, `SESSION_IDLE_SECONDS` verkürzbar). | Automatische Abmeldung, PIN-Bildschirm. | AUTH-016 | | |
| D-10 | Sprache in der Kassen-App auf Deutsch und Englisch stellen. | Alle Texte übersetzt; Beträge und Uhrzeiten im Format der Sprache, Zeitzone Luxemburg. | I18N-001, GEN-002 | | |
| D-11 | Mit Lineal/Entwicklerwerkzeugen die kleinsten Schaltflächen prüfen. | Alle mindestens 48 × 48 px; ein Getränk in 2 Tipps (Kategorie, Artikel). | NFR-006 | | |

## E. Ohne Internet und ohne Bridge

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| E-01 | (Demo-Bridge hat keine Cloud.) Statusleiste ansehen. | „Cloud getrennt seit …“; Kasse und Druck arbeiten trotzdem vollständig. | OFF-001, OFF-010, OFF-011 | 2 | |
| E-02 | Ablauf D-02…D-06 an Tisch 2 wiederholen. | Gleiches Ergebnis wie mit Cloud. | OFF-011 | 2 | |
| E-03 | Demo-Bridge im Terminal beenden (Strg+C). Tablet 1: zwei Positionen an Tisch 2 hinzufügen; Seite neu laden. | Statusleiste „Bridge getrennt“, „2 ausstehend“; Positionen bleiben nach Neuladen sichtbar. | OFF-003, OFF-004, NFR-010 | 2 | |
| E-04 | Demo-Bridge wieder starten (**neuer Zustand**, In-Memory), Tablet neu koppeln. | Hinweis: Die Demo-Bridge speichert nicht dauerhaft; die echte Bridge (Abschnitt G) behält ihre Daten. Ausstehende Befehle werden gesendet oder mit Grund abgelehnt, nie stillschweigend verworfen. | OFF-004, NFR-011 | 2 | |
| E-05 | Nachweis „jedes Ereignis genau einmal in der Cloud“: Ergebnis von A-04 und Test „[OFF-005] Ergebnis“ ansehen. | Anzahl Ereignisse Cloud = Bridge, keine doppelten IDs, keine offenen Konflikte. | OFF-005, OFF-006 | 2 | |

## F. Druck

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| F-01 | Datei `/tmp/boho-bons/OFFLINE-Cuisine` anlegen; an Tisch 2 einen Burger senden. | Statusleiste „Erreur imprimante : Cuisine“; kein Küchenbon; nach den Wiederholungen (bis ca. 45 s) Bon auf dem Ersatzdrucker (`*-Bar.txt`) mit gekennzeichneter Wiederholung. | PRT-012, PRT-016…018, MON-006 | 4 | |
| F-02 | Datei wieder löschen; einen weiteren Artikel an die Küche senden. | Bon in `*-Cuisine.txt`; Statusleiste wieder „Imprimantes OK“. (Nachdruck und Testseite aus der Kasse fehlen noch, K-39; Testseite über das Werkzeug in F-04.) | PRT-018, POS-023 | 4 | |
| F-03 | Einen Bon mit Umlauten und Akzenten (Œuf, Crème brûlée) ansehen. | Zeichen korrekt, „Œ“ als „OE“ bei CP858 (K-29). | PRT-024 | 5 | |
| F-04 | Testseite an einem echten Drucker: `pnpm --filter @boho/printing print:test-page -- --host <IP> --code-page CP858 --width 80 --locale fr` (sobald Q-HW-02 beantwortet). | Testseite mit Umlauten, Schnitt, Statusmeldung. | PRT-025, Q-HW-02 | 7 | |

## G. Bridge-Betrieb (Testrechner, nicht im Service)

Voraussetzung: Staging-Cloud (Q-TEC-01) und ein signiertes Bridge-Image. Bis dahin sind G-01…G-04 **blockiert**
(K-44); die Skripte sind automatisch getestet (TST-052).

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Kriterium | Ergebnis |
|---|---|---|---|---|---|
| G-01 | Installation nach `docs/operations/bridge-installation.md` §3 mit einem Kopplungscode vom Typ Bridge. | Container „healthy“; Backoffice zeigt die Bridge mit Lebenszeichen. | OPS-015, MON-005 | | |
| G-02 | Tablet mit installiertem CA-Profil öffnet `https://bridge…:8443/`; als App zum Startbildschirm hinzufügen. | Kein Zertifikatsfehler; App startet im Vollbild. | SEC-003, OPS-008, K-43 | | |
| G-03 | Nach einer Stunde `/srv/boho-backup` prüfen; `sha256sum -c` auf die neueste Datei. | Neue Sicherung, Prüfsumme OK. | BAK-008 | | |
| G-04 | Update außerhalb des Fensters versuchen; dann im Fenster mit einem absichtlich defekten Image. | Erst abgelehnt; dann automatische Rückkehr zur Vorversion, `failed-*.db` vorhanden. | OPS-007, OFF-024 | | |
| G-05 | Metriken mit Token abrufen (`curl -H "Authorization: Bearer …" …/lan/v1/metrics`), ohne Token. | Mit Token Messwerte; ohne Token 401. | MON-004…007 | | |

## H. Härtung der Bridge (vor Ort)

| Nr. | Schritt | Erwartetes Ergebnis | Anforderungen | Ergebnis |
|---|---|---|---|---|
| H-01 | `lsblk -f` und `cryptsetup status` auf der Bridge. | System- und Sicherungsdatenträger mit LUKS verschlüsselt; Start ohne Eingabe (TPM). | SEC-020 | |
| H-02 | Von außen (Mobilfunk) Portscan auf die öffentliche IP des Restaurants. | Kein offener Port zur Bridge. | SEC-020 | |
| H-03 | `nft list ruleset`. | Eingehend nur 8443 aus dem Restaurant-LAN und SSH aus dem Verwaltungsnetz. | SEC-020 | |
| H-04 | Fernzugriff über den Wartungstunnel; SSH mit Passwort versuchen. | Tunnel funktioniert; Passwort-Anmeldung abgelehnt. | SEC-020 | |
| H-05 | `/etc/apt/apt.conf.d/50unattended-upgrades` prüfen. | Sicherheitsupdates aktiv, Neustart nur außerhalb der Servicezeiten. | SEC-020 | |
| H-06 | Tablets: Kiosk-/geführter Modus aktiv; Verlassen der App nur mit Code. | Wie beschrieben. | SEC-021 | |

## I. Testbetrieb mit echter Hardware im Restaurant (Kriterium 7)

Voraussetzung: Q-HW-01 (Tablets), Q-HW-02 (Drucker), Q-TEC-01 (Hosting). Nur Testartikel, keine echten Umsätze.

| Nr. | Schritt | Erwartetes Ergebnis | Kriterium | Ergebnis |
|---|---|---|---|---|
| I-01 | Abschnitt D an zwei echten Tablets mit der echten Bridge und den echten Druckern. | Wie D; Statuswechsel auf dem zweiten Tablet < 1 s. | 1, 3, 5 | |
| I-02 | Router-Internet trennen, Abschnitt E-02 wiederholen, Internet wieder verbinden. | Betrieb ohne Unterbrechung; Backoffice zeigt danach alle Bestellungen, Konfliktliste leer. | 2 | |
| I-03 | Küchendrucker ausschalten, Bon senden, wieder einschalten. | Wie F-01; Alarm im Backoffice. | 4 | |
| I-04 | Kassenaktion auf dem Referenz-Tablet stoppen (Video mit Zeitstempel oder Stoppuhr, 20 Tipps). | Position erscheint in unter 200 ms (95 % der Tipps). | 6 | |

## J. Dokumentation

| Nr. | Schritt | Erwartetes Ergebnis | Ergebnis |
|---|---|---|---|
| J-01 | `CHANGELOG.md` (Phase 2), `docs/KNOWN_ISSUES.md`, `docs/DECISION_LOG.md` (DEC-052…062) lesen. | Änderungen und Abweichungen nachvollziehbar; jede Entscheidung angenommen oder zurückgewiesen. | |
| J-02 | Benutzerhandbücher `docs/user-guides/kasse.md`, `backoffice-katalog.md`, `backoffice-tischplan.md`, `katalog-import.md` durchgehen. | Für Servicepersonal bzw. Manager verständlich. | |
| J-03 | `docs/operations/bridge-installation.md` und `docs/operations/printers.md` durchgehen. | Installation und Notfall ohne Entwickler nachvollziehbar. | |

## Abnahmeerklärung

| Rolle | Name | Datum | Ergebnis |
|---|---|---|---|
| Betreiber (Owner) | (Freigabe im Projektverlauf) | 2026-12-21 | Phase 2 freigegeben; Abschnitt G offen (blockiert durch Q-TEC-01/K-44), Abschnitt I offen (echte Hardware, Q-HW-01/02) |
| Prüfende Person | | | |
