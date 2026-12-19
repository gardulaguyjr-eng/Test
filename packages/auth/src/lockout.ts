/**
 * Sperre nach Fehlversuchen (AUTH-008): nach `threshold` aufeinanderfolgenden Fehlversuchen wird
 * für `baseMinutes` gesperrt; jede weitere Sperre verdoppelt die Dauer bis `maxMinutes`.
 */
export interface LockoutPolicy {
  threshold: number;
  baseMinutes: number;
  maxMinutes: number;
}

export const DEFAULT_LOCKOUT_POLICY: LockoutPolicy = { threshold: 5, baseMinutes: 15, maxMinutes: 24 * 60 };

export interface LockoutState {
  failedCount: number;
  lockCount: number;
  lockedUntil: Date | null;
}

export function isLocked(state: Pick<LockoutState, 'lockedUntil'>, now = new Date()): boolean {
  return state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime();
}

/** Neuer Zustand nach einem Fehlversuch. */
export function registerFailure(state: LockoutState, policy = DEFAULT_LOCKOUT_POLICY, now = new Date()): LockoutState & { lockedNow: boolean } {
  const failedCount = state.failedCount + 1;
  if (failedCount < policy.threshold) {
    return { failedCount, lockCount: state.lockCount, lockedUntil: state.lockedUntil, lockedNow: false };
  }
  const lockCount = state.lockCount + 1;
  const minutes = Math.min(policy.baseMinutes * 2 ** (lockCount - 1), policy.maxMinutes);
  return { failedCount: 0, lockCount, lockedUntil: new Date(now.getTime() + minutes * 60_000), lockedNow: true };
}

/** Zustand nach erfolgreicher Anmeldung. */
export function registerSuccess(): LockoutState {
  return { failedCount: 0, lockCount: 0, lockedUntil: null };
}
