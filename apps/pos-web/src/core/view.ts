import { applyCommand, type Authorizer, type CommandEnvelope, type LocationState, type OrderError } from '@boho/domain';
import { PermissionSet } from '@boho/permissions';
import type { Grant } from './bridge-client.js';

/** Rechte des angemeldeten Mitarbeiters für die Vorprüfung auf dem Gerät (die Bridge prüft maßgeblich) */
export function authorizerFor(grants: readonly Grant[]): Authorizer {
  const set = new PermissionSet(grants);
  return { has: (k) => set.has(k as never), constraintsFor: (k) => set.constraintsFor(k as never) };
}

/**
 * Vorläufige Anzeige (OFF-004, NFR-001): letzter bestätigter Zustand der Bridge plus die noch
 * ausstehenden Befehle dieses Geräts, mit derselben Domänenlogik angewendet. So reagiert die
 * Oberfläche sofort, auch wenn die Bridge kurz nicht erreichbar ist. Befehle, die schon hier
 * scheitern würden, werden gemeldet und nicht angewendet.
 */
export function optimisticState(base: LocationState, pending: readonly CommandEnvelope[], actor: Authorizer): { state: LocationState; failed: string[] } {
  let state = base;
  const failed: string[] = [];
  for (const env of pending) {
    const r = applyCommand(state, env, { actor });
    if (r.ok) state = r.state;
    else failed.push(env.eventId);
  }
  return { state, failed };
}

/** Vorprüfung vor dem Einreihen: `APPROVAL_REQUIRED` öffnet die Manager-Freigabe (POS-016) */
export function precheck(state: LocationState, env: CommandEnvelope, actor: Authorizer): OrderError | null {
  const r = applyCommand(state, env, { actor });
  return r.ok ? null : r.error;
}
