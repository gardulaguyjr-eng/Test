# apps/local-bridge

Lokaler Dienst im Restaurant (NestJS + SQLite): Betrieb bei Internetausfall, Druck, Echtzeitverteilung.
Beschreibung: `docs/architecture/local-bridge.md`.

```bash
pnpm --filter @boho/local-bridge test        # Unit-, LAN- und Abgleichstests (TST-048, TST-049)
BRIDGE_TENANT_ID=… BRIDGE_LOCATION_ID=… BRIDGE_MASTER_DATA_FILE=./md.json pnpm --filter @boho/local-bridge start
```

Konfiguration: `src/config.ts`. Außerhalb von Entwicklung/Test sind `BRIDGE_TLS_CERT_FILE` und
`BRIDGE_TLS_KEY_FILE` Pflicht (SEC-003). Die Datenbank liegt unter `BRIDGE_DB_PATH` (Standard `./data/bridge.db`).
Cloud-Abgleich: `BRIDGE_CLOUD_URL`, `BRIDGE_DEVICE_ID`, `BRIDGE_DEVICE_KEY_FILE` (siehe `docs/architecture/local-bridge.md` §7).
