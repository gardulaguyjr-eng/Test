// Liest alle Anforderungen (ID, Priorität, Text, Phase) aus den Tabellen in docs/*.md.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('..', import.meta.url).pathname;
const ROW = /^\|\s*([A-Z]{2,5}-\d{3})\s*\|\s*(MUST|SHOULD|COULD|OUT_OF_SCOPE)\s*\|(.*)\|\s*([^|]*)\|\s*$/;

/** Phasen-Spalte "1", "1/4", "1–7", "2-3", "–" → Menge von Phasen. */
export function parsePhases(raw) {
  const out = new Set();
  for (const part of raw.split(/[/,]/).map((s) => s.trim())) {
    const range = /^(\d)\s*[–-]\s*(\d)$/.exec(part);
    if (range) for (let p = Number(range[1]); p <= Number(range[2]); p++) out.add(p);
    else if (/^\d$/.test(part)) out.add(Number(part));
  }
  return out;
}

export function loadRequirements() {
  const docs = join(ROOT, 'docs');
  const reqs = new Map();
  for (const f of readdirSync(docs).filter((x) => x.endsWith('.md'))) {
    for (const line of readFileSync(join(docs, f), 'utf8').split('\n')) {
      const m = ROW.exec(line);
      if (!m) continue;
      const [, id, priority, text, phase] = m;
      reqs.set(id, { id, priority, text: text.trim(), phases: parsePhases(phase), firstPhase: Math.min(...parsePhases(phase)), doc: f });
    }
  }
  return reqs;
}
