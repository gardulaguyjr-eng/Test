/**
 * Bausteine der Bridge für systemübergreifende Tests (Modul 2.12, TST-053): Bridge, Abgleich und
 * Cloud-Client mit echter API. Nicht für den Betrieb; das Image startet `main.ts`.
 */
export { BridgeCore } from './core/bridge.js';
export { systemClock, ManualClock, type Clock } from './core/clock.js';
export { openDatabase } from './store/database.js';
export { CloudClient } from './sync/cloud-client.js';
export { CloudSync } from './sync/cloud-sync.js';
