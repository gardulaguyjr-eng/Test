import { ORDER_SCHEMA_VERSION, type CommandEnvelope } from '@boho/domain';
import { commandEnvelopeSchema, stampedEnvelopeSchema } from '@boho/validation';

export type ParseResult =
  | { ok: true; envelope: CommandEnvelope }
  | { ok: false; error: { code: 'UNSUPPORTED_SCHEMA_VERSION'; details: { received: unknown; supported: number } } | { code: 'INVALID_COMMAND'; details: { issues: { path: string; message: string }[] } } };

/**
 * Eingang jedes Befehls (Bridge und Cloud). Eine fremde Schemaversion wird nie geraten oder
 * umgedeutet, sondern abgelehnt und gemeldet (OFF-021): das Gerät muss aktualisiert werden.
 */
export function parseEnvelope(raw: unknown, opts: { stamped?: boolean } = {}): ParseResult {
  const version = typeof raw === 'object' && raw !== null ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (version !== ORDER_SCHEMA_VERSION) {
    return { ok: false, error: { code: 'UNSUPPORTED_SCHEMA_VERSION', details: { received: version ?? null, supported: ORDER_SCHEMA_VERSION } } };
  }
  // Geräte senden nie Fakten der Bridge (stamp); nur Journal und Cloud-Abgleich tragen sie (DEC-064)
  const r = (opts.stamped ? stampedEnvelopeSchema : commandEnvelopeSchema).safeParse(raw);
  if (!r.success) {
    return { ok: false, error: { code: 'INVALID_COMMAND', details: { issues: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })) } } };
  }
  return { ok: true, envelope: r.data };
}
