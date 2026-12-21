import { z } from 'zod';
import { masterDataSnapshotSchema } from './masterdata.js';
import { uuidSchema } from './common.js';

const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

/**
 * Abgleich Bridge ↔ Cloud (Modul 2.9, OFF-004…OFF-009, AUD-006, MON-005…007).
 * Nur Geräte vom Typ BRIDGE dürfen diese Endpunkte aufrufen; Standort und Mandant ergeben sich
 * aus dem Gerätetoken, nie aus dem Anfragekörper.
 */
const isoTs = z.iso.datetime({ offset: true });
const seq = z.int().min(1).max(2_147_483_647);
const ackSeq = z.int().min(0).max(2_147_483_647);

// --- Stammdaten Cloud → Bridge (OFF-007) --------------------------------------------------------
export const masterDataPullQuerySchema = z.strictObject({ knownVersion: z.coerce.number().int().min(0).max(2_147_483_647).optional() });
/** `snapshot` ist null, wenn die Bridge den aktuellen Stand schon hat (`version` = knownVersion). */
export const masterDataPullResponseSchema = z.object({ version: z.int().min(1), snapshot: masterDataSnapshotSchema.nullable() });

// --- Hochladen Bridge → Cloud (OFF-006, AUD-006, CAT-012) -------------------------------------
export const MAX_SYNC_JOURNAL_ENTRIES = 200;
export const MAX_SYNC_AUDIT_ENTRIES = 500;
// Der Körper ist bereits JSON; z.json() wäre rekursiv und sprengt die OpenAPI-Erzeugung
const jsonValue = z.unknown();
export const syncJournalEntrySchema = z.strictObject({
  locationSeq: seq,
  /** Befehl wie auf der Bridge angenommen; die Cloud prüft ihn erneut mit commandEnvelopeSchema */
  envelope: z.record(z.string(), jsonValue),
  deviceIssuedAt: isoTs,
  acceptedAt: isoTs,
});
export const syncAuditEntrySchema = z.strictObject({
  seq,
  at: isoTs,
  deviceId: uuidSchema.nullable(),
  employeeId: uuidSchema.nullable(),
  approvedBy: uuidSchema.nullable(),
  action: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_.]*$/),
  resourceType: z.string().min(1).max(40).regex(/^[a-z][a-z0-9_]*$/),
  resourceId: z.string().max(200).nullable(),
  before: jsonValue,
  after: jsonValue,
  reason: z.string().max(500).nullable(),
  locationSeq: seq.nullable(),
});
export const syncSoldOutChangeSchema = z.strictObject({ productId: uuidSchema, soldOut: z.boolean(), changedAt: isoTs, changedBy: uuidSchema });
export const syncPushRequestSchema = z.strictObject({
  journal: z.strictObject({ fromSeq: seq, entries: z.array(syncJournalEntrySchema).min(1).max(MAX_SYNC_JOURNAL_ENTRIES) }).nullable(),
  audit: z.strictObject({ fromSeq: seq, entries: z.array(syncAuditEntrySchema).min(1).max(MAX_SYNC_AUDIT_ENTRIES) }).nullable(),
  soldOut: z.array(syncSoldOutChangeSchema).max(1000),
});
const errorShape = z.object({ code: z.string(), details: z.unknown().optional() });
export const journalAckSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), ackUpToSeq: ackSeq, applied: z.int().min(0), skipped: z.int().min(0) }),
  z.object({ status: z.literal('gap'), ackUpToSeq: ackSeq, expectedFromSeq: seq }),
  z.object({ status: z.literal('diverged'), ackUpToSeq: ackSeq, atSeq: seq, error: errorShape }),
]);
export const auditAckSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), ackUpToSeq: ackSeq, applied: z.int().min(0), skipped: z.int().min(0) }),
  z.object({ status: z.literal('gap'), ackUpToSeq: ackSeq, expectedFromSeq: seq }),
]);
export const syncPushResponseSchema = z.object({
  journal: journalAckSchema.nullable(),
  audit: auditAckSchema.nullable(),
  /** Stand der Cloud auch ohne Batch, damit eine neu eingerichtete Bridge weiß, wo sie steht */
  cursors: z.object({ journal: ackSeq, audit: ackSeq }),
  soldOut: z.object({ applied: z.int().min(0), ignored: z.int().min(0) }),
});

// --- Lebenszeichen (MON-005, MON-006, MON-007) ------------------------------------------------
export const bridgePrinterStatusSchema = z.strictObject({
  printerId: uuidSchema,
  state: z.enum(['OK', 'ERROR', 'UNKNOWN']),
  queued: z.int().min(0).max(100_000),
  failed: z.int().min(0).max(100_000),
  lastError: z.string().max(200).nullable(),
});
export const bridgeHeartbeatRequestSchema = z.strictObject({
  bridgeTime: isoTs,
  appVersion: z.string().max(40).nullable(),
  journalSeq: ackSeq,
  cloudAckedSeq: ackSeq,
  auditBacklog: z.int().min(0).max(2_147_483_647),
  masterDataVersion: z.int().min(0).nullable(),
  printers: z.array(bridgePrinterStatusSchema).max(100),
});
export const bridgeHeartbeatResponseSchema = z.object({ serverTime: isoTs, clockSkewMs: z.int() });

// --- Backoffice (MON-007, OFF-009) ------------------------------------------------------------
export const bridgeStatusSchema = z.object({
  deviceId: uuidSchema,
  name: z.string(),
  locationId: uuidSchema,
  status: z.enum(['ACTIVE', 'REVOKED']),
  lastSeenAt: isoTs.nullable(),
  /** true, wenn das letzte Lebenszeichen älter als 5 Minuten ist (MON-005) */
  stale: z.boolean(),
  appVersion: z.string().nullable(),
  journalSeq: z.int().nullable(),
  cloudSeq: z.int(),
  backlog: z.int().nullable(),
  auditBacklog: z.int().nullable(),
  masterDataVersion: z.int().nullable(),
  currentMasterDataVersion: z.int().nullable(),
  clockSkewMs: z.int().nullable(),
  printers: z.array(z.object({ printerId: uuidSchema, state: z.enum(['OK', 'ERROR', 'UNKNOWN']), queued: z.int(), failed: z.int(), lastError: z.string().nullable() })),
  openConflicts: z.int(),
});
export const bridgeStatusListSchema = listOf(bridgeStatusSchema);
export const syncConflictSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  kind: z.string(),
  stream: z.enum(['journal', 'audit']),
  atSeq: z.int(),
  details: z.unknown(),
  createdAt: isoTs,
  resolvedAt: isoTs.nullable(),
  resolvedBy: uuidSchema.nullable(),
  resolution: z.string().nullable(),
});
export const syncConflictListSchema = listOf(syncConflictSchema);
export const syncConflictListQuerySchema = z.strictObject({ open: z.enum(['true', 'false']).optional() });
export const resolveSyncConflictRequestSchema = z.strictObject({ resolution: z.string().trim().min(3).max(500) });
