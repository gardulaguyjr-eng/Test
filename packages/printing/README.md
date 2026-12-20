# @boho/printing

ESC/POS-Rendering, Bon-Layouts und Wiederholungslogik (PRT-*), laufzeitunabhängig.
`@boho/printing/node`: TCP-Versand und Drucker-Simulator für Tests.

- `codepage.ts`: Kodierung mit Ersatzregeln (PRT-016); `codepage-tables.ts` ist erzeugt
- `document.ts`: Druckdokument, Umbruch, ESC/POS-Renderer (PRT-017, PRT-024)
- `parser.ts`: ESC/POS-Parser und lesbare Vorschau (Snapshots, Simulator)
- `layouts/`: Küchenbon, Testseite (Texte aus `@boho/translations`)
- `retry.ts`: Entscheidung nach jedem Versuch (PRT-004, PRT-005, PRT-011)
- `node/transport.ts`, `node/simulator.ts`, `node/cli.ts`

Testseite an echter Hardware: siehe `docs/operations/printers.md`.
Snapshots aktualisieren (nur nach Prüfung der Änderung): `pnpm --filter @boho/printing exec vitest run -u`.
