import { describe, expect, it } from 'vitest';
import { decideAfterAttempt, initialJobState, type AttemptOutcome, type Decision } from './retry.js';

const off: AttemptOutcome = { kind: 'NOT_PRINTED', reason: 'connect_timeout' };
const unknown: AttemptOutcome = { kind: 'UNKNOWN_OUTCOME', reason: 'connection_lost' };
const ok: AttemptOutcome = { kind: 'PRINTED' };

function run(outcomes: AttemptOutcome[], fallbackPrinterId: string | null): Decision[] {
  let state = initialJobState('P1');
  return outcomes.map((o) => {
    const d = decideAfterAttempt(state, o, { fallbackPrinterId });
    state = d.state;
    return d;
  });
}

describe('[TST-013] [PRT-004] [PRT-005] [PRT-011] Wiederholung und Ersatzdrucker', () => {
  it('[PRT-005] steigende Wartezeit, nach 3 Fehlschlägen sofort Ersatzdrucker mit Alarm', () => {
    const d = run([off, off, off, ok], 'P2');
    expect(d.map((x) => x.status)).toEqual(['RETRYING', 'RETRYING', 'RETRYING', 'PRINTED']);
    expect(d.map((x) => (x.status === 'RETRYING' ? x.delayMs : null))).toEqual([2000, 5000, 0, null]);
    expect(d[2]).toMatchObject({ alert: 'fallback', state: { printerId: 'P2', attemptsOnPrinter: 0, usedFallback: true } });
    expect(d[3]!.state).toMatchObject({ printerId: 'P2', attempts: 4 });
  });

  it('[PRT-005] ohne Ersatzdrucker: Abbruch mit Alarm, kein endloses Wiederholen', () => {
    const d = run([off, off, off], null);
    expect(d.at(-1)).toMatchObject({ status: 'FAILED', alert: 'failed' });
  });

  it('[PRT-005] auch der Ersatzdrucker fällt aus: Abbruch mit Alarm; Ersatz wird nur einmal genutzt', () => {
    const d = run([off, off, off, off, off, off], 'P2');
    expect(d.map((x) => x.status)).toEqual(['RETRYING', 'RETRYING', 'RETRYING', 'RETRYING', 'RETRYING', 'FAILED']);
    expect(d.at(-1)!.state.printerId).toBe('P2');
  });

  it('[PRT-005] Ersatzdrucker gleich dem Drucker selbst wird nicht genutzt', () => {
    expect(run([off, off, off], 'P1').at(-1)!.status).toBe('FAILED');
  });

  it('[PRT-011] unbekannter Ausgang: nächster Druck wird als Wiederholung gekennzeichnet', () => {
    const d = run([unknown, ok], null);
    expect(d[0]).toMatchObject({ status: 'RETRYING', state: { markRetry: true } });
    expect(d[1]).toMatchObject({ status: 'PRINTED', state: { markRetry: false } });
    // Kennzeichnung bleibt auch nach weiteren sicheren Fehlschlägen erhalten
    expect(run([unknown, off], null)[1]!.state.markRetry).toBe(true);
  });

  it('[PRT-004] Obergrenze aller Versuche', () => {
    const d = run([off, off], null).concat();
    expect(decideAfterAttempt({ ...initialJobState('P1'), attempts: 7 }, off, { fallbackPrinterId: 'P2' })).toMatchObject({ status: 'FAILED', alert: 'failed' });
    expect(d).toHaveLength(2);
  });
});
