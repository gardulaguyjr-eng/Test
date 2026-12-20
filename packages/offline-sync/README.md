# @boho/offline-sync

Befehls-Journal, Outbox der Geräte und Replikation Bridge → Cloud (OFF-003…OFF-008, OFF-021).
Ohne Netzwerk- und Speicherzugriff; Transport und Persistenz liefern Bridge (Modul 2.8) und Cloud (Modul 2.9).

- `parseEnvelope`: Zod-Prüfung, fremde Schemaversion wird abgelehnt.
- `Journal`: idempotent je `eventId`, lückenlose `locationSeq`, `replay` für den Neustart.
- `Outbox`: Befehle des Geräts bis zur Cloud-Quittung, Wiederholung mit Backoff.
- `receiveBatch` / `Replicator`: Batches mit Lücken- und Abweichungserkennung.

Beschreibung: `docs/architecture/orders-and-sync.md`. Tests: `pnpm test` (TST-010, TST-011, TST-047).
