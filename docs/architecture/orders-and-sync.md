# Bestell-Domäne und Sync-Protokoll (Modul 2.7)

Stand: 2026-12-20. Anforderungen: POS-001…022, TBL-005…007, OFF-003…008, OFF-020, OFF-021.
Code: `packages/domain/src/order/`, `packages/validation/src/commands.ts`, `packages/offline-sync/`.

## 1. Grundidee

Jede Änderung an einer Bestellung ist ein **Befehl** (`CommandEnvelope`): auf dem Gerät mit eigener
`eventId` (UUIDv7) erzeugt, mit `schemaVersion`, Gerät, Mitarbeiter und ggf. Manager-Freigabe. Ein reiner
Zustandsautomat `applyCommand(state, envelope, ctx)` prüft Rechte und Fachregeln und liefert den neuen
Zustand plus Ereignisse (Bestellung/Tisch geändert, Küchenbon, Audit-Hinweis). Er hat keinen Netz-,
Uhr- oder Speicherzugriff und läuft unverändert auf Tablet, Bridge und Cloud.

```mermaid
flowchart LR
  T[Tablet: Outbox] -- Befehl, beliebig oft --> B[Bridge: Journal]
  B -- angenommen / abgelehnt --> T
  B -- Batch ab letzter Quittung --> C[Cloud: Journal-Kopie]
  C -- Quittung bis locationSeq --> B
  B -- Cloud-Quittung --> T
```

## 2. Befehle

| Befehl | Wirkung | Recht |
|---|---|---|
| `order.open` | Tisch-, Theken- oder Mitnahmebestellung; Tisch wird belegt | `order.create` |
| `order.setGuests` | Gästezahl | `order.edit` |
| `order.addLine` | Position mit Preis-Snapshot, Modifiern, Hinweisen, Sitzplatz, Gang, Menü-Bestandteilen | `order.edit`; offene Artikel/manueller Preis zusätzlich `order.price.override` |
| `order.updateLine`, `order.removeLine` | nur solange nicht gesendet | `order.edit` |
| `order.holdLines` | halten/freigeben | `order.edit` |
| `order.send`, `order.fireCourse` | Küchenbons je Station; ab dem zweiten Senden „Nachsendung“ | `order.edit` |
| `order.resend` | Nachdruck eines Sendevorgangs (aktueller Stand, „Nachdruck“) | `order.edit` |
| `order.voidLine` | Storno gesendeter Mengen; Grund Pflicht; Storno-Bon | `order.cancel` (Service: nur eigene, nur 5 min nach dem Senden), sonst Freigabe |
| `order.returnLine` | Retoure (zubereitet, zurückgegangen); kein Bon | wie Storno |
| `order.setLineDiscount`, `order.setDiscount` | Rabatt mit Grund | `order.discount` mit Rollengrenze, darüber Freigabe |
| `order.setAllergyNote` | Allergiehinweis für Tisch oder Sitzplatz; auf jedem Bon | `order.edit` |
| `order.move`, `order.moveLines`, `order.merge` | Tisch wechseln/trennen, Positionen verschieben, zusammenlegen | `order.edit` |
| `order.transfer` | an anderen Mitarbeiter übergeben | `order.transfer` (Service: nur eigene) |
| `order.cancel` | ganze Bestellung, nur ohne gesendete Positionen | `order.cancel` |
| `table.setStatus` | „zu reinigen“ → „frei“ | `order.edit` |

**Freigabe (POS-016):** Fehlt einem Mitarbeiter ein Recht oder reicht seine Grenze nicht, wird der Befehl mit
`APPROVAL_REQUIRED` abgelehnt. Mit `approvedBy` (von der Bridge nach PIN-Prüfung gesetzt) wird stattdessen
das Recht des Freigebenden geprüft; reicht auch das nicht: `APPROVAL_INSUFFICIENT`. Die Freigabe steht im Audit.

**Bezahlen und Schließen** einer Bestellung folgen in Phase 3; „reserviert“ als Tischstatus in Phase 4.

## 3. Konfliktregeln (OFFLINE_STRATEGY §5)

- Hinzufügen ist additiv: zwei Geräte fügen gleichzeitig hinzu, beide werden angenommen.
- Gesendete Positionen werden nie geändert oder entfernt, sondern storniert. Ein Gerät, das eine inzwischen
  gesendete Position ändern will, erhält `LINE_ALREADY_SENT` und den aktuellen Stand.
- Belegter Zieltisch: `TABLE_OCCUPIED`.
- Jeder Fehler hat einen stabilen Code (`OrderErrorCode`) für Anzeige und Tests.

## 4. Journal, Outbox, Replikation (`@boho/offline-sync`)

- **Eingang:** `parseEnvelope` prüft das Zod-Schema. Eine fremde `schemaVersion` wird abgelehnt und gemeldet
  (`UNSUPPORTED_SCHEMA_VERSION`, OFF-021), nie umgedeutet.
- **Journal (Bridge führend):** Angenommene Befehle erhalten eine lückenlose `locationSeq`. Dieselbe `eventId`
  wirkt genau einmal; eine Wiederholung erhält das ursprüngliche Ergebnis (auch eine Ablehnung). `replay`
  baut den Zustand nach einem Neustart identisch auf. Bereits angenommene Einträge werden dabei nicht erneut
  gegen inzwischen geänderte Rollen geprüft (`REPLAY_CONTEXT`); die Fachregeln gelten weiter.
- **Outbox (Tablet):** Befehle bleiben bis zur Cloud-Quittung; Wiederholung mit 0,5 s → 10 s Abstand;
  Reihenfolge bleibt erhalten; Ablehnungen bleiben sichtbar, bis der Nutzer sie verwirft.
- **Replikation Bridge → Cloud:** Batches lückenlos ab der letzten Quittung. Die Cloud überspringt Bekanntes,
  meldet Lücken (`gap`) statt sie zu überbrücken und stoppt bei fachlicher Abweichung (`diverged`, Alarm).
  Verspätete ältere Quittungen setzen den Stand nicht zurück.

## 5. Was Modul 2.8–2.9 ergänzt

- Persistenz (SQLite auf der Bridge, PostgreSQL in der Cloud), Transport (LAN/TLS, WebSocket) und Broadcast.
- Die Bridge setzt die **fachliche Zeit** (`issuedAt`) beim Eingang (OFF-019); Tablet-Uhren werden nicht vertraut.
- Die Bridge prüft den Preis-Snapshot gegen den Katalog und ergänzt Stationsname, Druckerroute und Bonsprache.

Umgesetzt in Modul 2.8 (`docs/architecture/local-bridge.md`). Offene Artikel dürfen auf eine Katalogvorlage verweisen (`productId` einer Artikelart „offen“, DEC-059).

## 6. Abgleich Bridge ↔ Cloud (Modul 2.9)

```
Bridge (CloudSync, alle 5 s)                       Cloud (/api/v1/sync/*, nur Gerätetyp BRIDGE)
 ├─ POST /sync/heartbeat  ──────────────────────▶  bridge_heartbeats (Rückstand, Drucker, Uhr)
 ├─ GET  /sync/master-data?knownVersion=n ──────▶  Schnappschuss aus der DB; Version steigt nur bei neuem Inhalt
 │   ◀── { version, snapshot | null }               (null = unverändert → zählt als Cloud-Kontakt, AUTH-014)
 └─ POST /sync/push { journal, audit, soldOut } ─▶  eine Transaktion, Cursor des Standorts gesperrt:
     ◀── Quittungen + Cursor                         domain_events (append-only) → Nachspielen → orders
                                                     audit_logs (Kette "<tenant>:bridge", ursprünglicher Zeitpunkt)
                                                     product_availability (neuerer fachlicher Zeitpunkt gewinnt)
```

- **Anmeldung:** Die Bridge signiert eine Gerätebehauptung mit ihrem Ed25519-Schlüssel (`signDeviceAssertion`)
  und erhält ein kurzlebiges Gerätetoken; Mandant und Standort ergeben sich nur aus dem Token.
- **Journal:** Die Cloud wendet jede `eventId` höchstens einmal an, meldet Lücken (`gap`) und hält bei einer
  fachlichen Abweichung an (`diverged`): Konflikt in `sync_conflicts`, Audit `sync.conflict.detected`,
  Anzeige im Backoffice. Die Bridge sendet danach kein Journal mehr, Audit und „ausverkauft“ laufen weiter.
- **Quittungen:** Die Bridge speichert sie dauerhaft (`meta`) und meldet den Stand per WebSocket an die Geräte
  (`{ type: 'cloud', online, since, cloudAckedSeq, diverged }`); Tablets entfernen Befehle aus der Outbox erst,
  wenn ihre `locationSeq` quittiert ist (OFF-004).
- **„Ausverkauft“:** Beide Seiten vergleichen den fachlichen Zeitpunkt der Änderung (`changedAt` bzw.
  `soldOutChangedAt` im Schnappschuss). Aus der Cloud übernommene Änderungen markiert die Bridge mit
  `changed_by = 'cloud'` und sendet sie nicht zurück.
- **Bestellsicht:** `orders` ist jederzeit aus `domain_events` neu aufbaubar und keine Rechnung; Rechnungen und
  Zahlungen folgen in Phase 3 als eigene, unveränderliche Datensätze.
- **Grenzen:** siehe `docs/KNOWN_ISSUES.md` K-36 bis K-38.
