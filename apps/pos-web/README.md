# apps/pos-web

Kassenoberfläche für Tablets als installierbare Web-App (DEC-052), gebaut mit Vite und React
(DEC-061) und von der Local Bridge ausgeliefert. Beschreibung: `docs/architecture/pos-web.md`,
Bedienung: `docs/user-guides/kasse.md`.

```bash
pnpm --filter @boho/pos-web build      # dist/ für die Bridge (BRIDGE_POS_DIR)
pnpm --filter @boho/pos-web test       # Unit-Tests
pnpm --filter @boho/pos-web test:e2e   # Browser-Tests gegen die Demo-Bridge
```
