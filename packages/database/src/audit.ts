import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical.js';
import type { Tx } from './client.js';
import { Prisma } from './generated/prisma/client.js';

/** Eintrag gemäß AUD-001. occurredAt wird vom Aufrufer gesetzt (offline: ursprünglicher Zeitpunkt). */
export interface AuditEntryInput {
  tenantId: string | null;
  source?: string;
  locationId?: string | null;
  actorUserId?: string | null;
  actorEmployeeId?: string | null;
  approvedByEmployeeId?: string | null;
  deviceId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  occurredAt?: Date;
  ip?: string | null;
  correlationId: string;
}

export function auditChainKey(tenantId: string | null, source = 'cloud'): string {
  return `${tenantId ?? 'platform'}:${source}`;
}

interface HashableAudit {
  chain: string;
  seq: bigint;
  tenantId: string | null;
  source: string;
  locationId: string | null;
  actorUserId: string | null;
  actorEmployeeId: string | null;
  approvedByEmployeeId: string | null;
  deviceId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  occurredAt: Date;
  ip: string | null;
  correlationId: string;
  prevHash: string | null;
}

/** SHA-256 über alle fachlichen Felder und den Vorgänger-Hash (AUD-003). */
export function computeAuditHash(e: HashableAudit): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        chain: e.chain,
        seq: e.seq,
        tenantId: e.tenantId,
        source: e.source,
        locationId: e.locationId,
        actorUserId: e.actorUserId,
        actorEmployeeId: e.actorEmployeeId,
        approvedByEmployeeId: e.approvedByEmployeeId,
        deviceId: e.deviceId,
        action: e.action,
        resourceType: e.resourceType,
        resourceId: e.resourceId,
        before: e.before ?? null,
        after: e.after ?? null,
        reason: e.reason,
        occurredAt: e.occurredAt,
        ip: e.ip,
        correlationId: e.correlationId,
        prevHash: e.prevHash,
      }),
    )
    .digest('hex');
}

/** Entfernt Felder, die nie ins Audit-Log gehören (SEC-012). */
const SECRET_KEYS = /^(password|passwordHash|pin|pinHash|token|refreshToken|refreshTokenHash|totpSecret|totpSecretEnc|secret|code|codeHash|recoveryCode|publicKeyPem)$/i;
export function scrubAuditValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(scrubAuditValue);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : scrubAuditValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Schreibt einen Audit-Eintrag in der übergebenen Transaktion (AUD-009) und verkettet ihn
 * mit dem Vorgänger derselben Kette. Ein Advisory-Lock serialisiert parallele Schreiber.
 */
export async function appendAudit(tx: Tx, input: AuditEntryInput): Promise<{ id: string; seq: bigint; hash: string }> {
  const source = input.source ?? 'cloud';
  const chain = auditChainKey(input.tenantId, source);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${chain}, 0))`;
  const last = await tx.auditLog.findFirst({
    where: { chain },
    orderBy: { seq: 'desc' },
    select: { seq: true, hash: true },
  });
  const occurredAt = input.occurredAt ?? new Date();
  const before = scrubAuditValue(input.before);
  const after = scrubAuditValue(input.after);
  const row: HashableAudit = {
    chain,
    seq: (last?.seq ?? 0n) + 1n,
    tenantId: input.tenantId,
    source,
    locationId: input.locationId ?? null,
    actorUserId: input.actorUserId ?? null,
    actorEmployeeId: input.actorEmployeeId ?? null,
    approvedByEmployeeId: input.approvedByEmployeeId ?? null,
    deviceId: input.deviceId ?? null,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    before,
    after,
    reason: input.reason ?? null,
    occurredAt: new Date(Math.floor(occurredAt.getTime())),
    ip: input.ip ?? null,
    correlationId: input.correlationId,
    prevHash: last?.hash ?? null,
  };
  const hash = computeAuditHash(row);
  const created = await tx.auditLog.create({
    data: {
      ...row,
      before: before === null ? Prisma.DbNull : (before as Prisma.InputJsonValue),
      after: after === null ? Prisma.DbNull : (after as Prisma.InputJsonValue),
      hash,
    },
    select: { id: true, seq: true, hash: true },
  });
  return created;
}

export interface AuditVerifyResult {
  ok: boolean;
  checked: number;
  firstBrokenSeq: number | null;
}

/** Prüft eine Kette auf Lücken, Reihenfolge und Manipulation (AUD-003). */
export async function verifyAuditChain(tx: Tx, chain: string, batchSize = 500): Promise<AuditVerifyResult> {
  let prevHash: string | null = null;
  let expectedSeq = 1n;
  let checked = 0;
  for (;;) {
    const rows = await tx.auditLog.findMany({
      where: { chain, seq: { gte: expectedSeq } },
      orderBy: { seq: 'asc' },
      take: batchSize,
    });
    if (rows.length === 0) break;
    for (const r of rows) {
      const recomputed = computeAuditHash({ ...r, before: r.before, after: r.after });
      if (r.seq !== expectedSeq || r.prevHash !== prevHash || r.hash !== recomputed) {
        return { ok: false, checked, firstBrokenSeq: Number(expectedSeq) };
      }
      prevHash = r.hash;
      expectedSeq += 1n;
      checked += 1;
    }
  }
  return { ok: true, checked, firstBrokenSeq: null };
}
