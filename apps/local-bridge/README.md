# apps/local-bridge

Lokaler Dienst im Restaurant (NestJS + SQLite): Betrieb bei Internetausfall, Druck, Echtzeitverteilung.
Beschreibung: `docs/architecture/local-bridge.md`.

```bash
pnpm --filter @boho/local-bridge test        # Unit- und LAN-Tests (TST-048)
BRIDGE_TENANT_ID=… BRIDGE_LOCATION_ID=… BRIDGE_MASTER_DATA_FILE=./md.json pnpm --filter @boho/local-bridge start
```

Konfiguration: `src/config.ts`. Außerhalb von Entwicklung/Test sind `BRIDGE_TLS_CERT_FILE` und
`BRIDGE_TLS_KEY_FILE` Pflicht (SEC-003). Die Datenbank liegt unter `BRIDGE_DB_PATH` (Standard `./data/bridge.db`).
