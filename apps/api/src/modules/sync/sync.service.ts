import { Inject, Injectable } from '@nestjs/common';
import { appendAudit, Prisma, type Tx } from '@boho/database';
import { createLocationState, orderTotals, type CommandEnvelope, type DomainEvent } from '@boho/domain';
import { Journal, parseEnvelope, receiveBatch, type JournalEntry, type ReplicationAck } from '@boho/offline-sync';
import { masterDataSnapshotSchema, type MasterDataSnapshot } from '@boho/validation';
import type { z } from 'zod';
import type { bridgeHeartbeatRequestSchema, syncPushRequestSchema } from '@boho/validation';
import { ApiError, notFound } from '../../common/api-error.js';
import { actorOf, type RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { collectFinanceRows, emptyFinanceRows, writeFinanceRows } from './finance.projection.js';
import { buildMasterDataContent, contentHash } from './masterdata.builder.js';

type PushInput = z.infer<typeof syncPushRequestSchema>;
type HeartbeatInput = z.infer<typeof bridgeHeartbeatRequestSchema>;
export interface BridgeDevice {
  deviceId: string;
  tenantId: string;
  locationId: string;
}
type AuditAck = { status: 'ok'; ackUpToSeq: number; applied: number; skipped: number } | { status: 'gap'; ackUpToSeq: number; expectedFromSeq: number };

/** Alarmgrenze für das Lebenszeichen (MON-005) */
export const BRIDGE_STALE_MS = 5 * 60_000;

/**
 * Abgleich mit der Local Bridge (Modul 2.9).
 *
 * - Stammdaten (OFF-007): Schnappschuss aus der Datenbank; die Version steigt nur bei geändertem Inhalt.
 * - Journal (OFF-005, OFF-006): lückenlos nach `locationSeq`, jede eventId höchstens einmal; die
 *   Cloud spielt die Befehle mit derselben Domänenlogik nach. Weicht das Ergebnis ab, wird ein
 *   Konflikt angelegt und nichts übernommen, was danach kommt (OFF-008, OFF-009).
 * - Audit (AUD-006): Einträge der Bridge mit ihrem ursprünglichen Zeitpunkt in eine eigene Kette.
 * - „Ausverkauft“ (CAT-012): letzter Schreiber nach fachlichem Zeitpunkt gewinnt (OFFLINE_STRATEGY §5).
 *
 * Alle Schritte eines Uploads laufen in einer Transaktion mit Sperre auf den Cursorn des Standorts;
 * eine Wiederholung desselben Uploads ändert nichts (OFF-004).
 */
@Injectable()
export class SyncService {
  /** Nachgespielter Zustand je Standort (Cache; maßgeblich sind domain_events und Cursor) */
  private readonly journals = new Map<string, { journal: Journal; tableKey: string }>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Nur gekoppelte Geräte vom Typ BRIDGE dürfen abgleichen. */
  async requireBridge(ctx: RequestContext): Promise<BridgeDevice> {
    const p = ctx.principal;
    if (!p || p.type !== 'device') throw new ApiError(403, 'FORBIDDEN');
    const d = await this.db.tenant(p.tenantId, (tx) => tx.device.findUnique({ where: { id: p.deviceId }, select: { type: true, status: true } }));
    if (!d || d.type !== 'BRIDGE' || d.status !== 'ACTIVE') throw new ApiError(403, 'SYNC_DEVICE_NOT_BRIDGE');
    return { deviceId: p.deviceId, tenantId: p.tenantId, locationId: p.locationId };
  }

  // ------------------------------------------------------------------ Stammdaten
  async masterData(bridge: BridgeDevice, knownVersion: number | undefined): Promise<{ version: number; snapshot: MasterDataSnapshot | null }> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.tenant(bridge.tenantId, async (tx) => {
          const content = await buildMasterDataContent(tx, bridge.tenantId, bridge.locationId);
          if (!content) throw new ApiError(404, 'LOCATION_NOT_FOUND');
          const hash = contentHash(content);
          const where = { tenantId_locationId: { tenantId: bridge.tenantId, locationId: bridge.locationId } };
          const row = await tx.masterDataVersion.findUnique({ where });
          let version: number;
          if (!row) {
            await tx.masterDataVersion.create({ data: { tenantId: bridge.tenantId, locationId: bridge.locationId, version: 1, contentHash: hash } });
            version = 1;
          } else if (row.contentHash !== hash) {
            const r = await tx.masterDataVersion.updateMany({ where: { tenantId: bridge.tenantId, locationId: bridge.locationId, version: row.version }, data: { version: row.version + 1, contentHash: hash } });
            if (r.count !== 1) throw new RetryableConflict();
            version = row.version + 1;
          } else version = row.version;
          if (knownVersion === version) return { version, snapshot: null };
          // Die Ausgabe wird gegen das Schema geprüft, das auch die Bridge anwendet
          const snapshot = masterDataSnapshotSchema.parse({ ...content, version, generatedAt: new Date().toISOString() });
          return { version, snapshot };
        });
      } catch (e) {
        if (e instanceof RetryableConflict || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) continue;
        throw e;
      }
    }
    throw new ApiError(409, 'CONFLICT_VERSION');
  }

  // ------------------------------------------------------------------ Upload
  async push(bridge: BridgeDevice, input: PushInput) {
    const { tenantId, locationId } = bridge;
    try {
      return await this.db.tenant(
        tenantId,
        async (tx) => {
          const cursors = await this.lockCursors(tx, tenantId, locationId);
          const journal = input.journal ? await this.pushJournal(tx, bridge, cursors.journal, input.journal) : null;
          const audit = input.audit ? await this.pushAudit(tx, bridge, cursors.audit, input.audit) : null;
          const soldOut = await this.pushSoldOut(tx, bridge, input.soldOut);
          const journalSeq = journal ? journal.ackUpToSeq : cursors.journal;
          const auditSeq = audit ? audit.ackUpToSeq : cursors.audit;
          await tx.syncCursor.updateMany({ where: { tenantId, locationId, stream: 'journal' }, data: { lastSeq: journalSeq } });
          await tx.syncCursor.updateMany({ where: { tenantId, locationId, stream: 'audit' }, data: { lastSeq: auditSeq } });
          return { journal, audit, cursors: { journal: journalSeq, audit: auditSeq }, soldOut };
        },
        { timeoutMs: 30_000 },
      );
    } catch (e) {
      this.journals.delete(locationId); // Cache kann vor dem Abbruch verändert worden sein
      throw e;
    }
  }

  /** Legt fehlende Cursor an und sperrt sie für die Dauer der Transaktion (serialisiert Uploads eines Standorts). */
  private async lockCursors(tx: Tx, tenantId: string, locationId: string): Promise<{ journal: number; audit: number }> {
    await tx.$executeRaw`INSERT INTO sync_cursors ("tenantId", "locationId", "stream", "lastSeq", "updatedAt")
      VALUES (${tenantId}::uuid, ${locationId}::uuid, 'journal', 0, now()), (${tenantId}::uuid, ${locationId}::uuid, 'audit', 0, now())
      ON CONFLICT DO NOTHING`;
    const rows = await tx.$queryRaw<{ stream: string; lastSeq: number }[]>`SELECT "stream", "lastSeq" FROM sync_cursors
      WHERE "tenantId" = ${tenantId}::uuid AND "locationId" = ${locationId}::uuid FOR UPDATE`;
    const of = (s: string) => rows.find((r) => r.stream === s)?.lastSeq ?? 0;
    return { journal: of('journal'), audit: of('audit') };
  }

  private async journalFor(tx: Tx, tenantId: string, locationId: string, lastSeq: number): Promise<Journal> {
    // alle Tische des Standorts, auch archivierte: eine Obermenge der Tische, die die Bridge kannte
    const tableIds = (await tx.diningTable.findMany({ where: { locationId }, select: { id: true }, orderBy: { id: 'asc' } })).map((t) => t.id);
    const tableKey = tableIds.join(',');
    const cached = this.journals.get(locationId);
    if (cached && cached.tableKey === tableKey && cached.journal.lastSeq === lastSeq) return cached.journal;
    const rows = await tx.domainEvent.findMany({ where: { locationId }, orderBy: { locationSeq: 'asc' }, select: { locationSeq: true, envelope: true } });
    const entries: JournalEntry[] = rows.map((r) => ({ locationSeq: r.locationSeq, envelope: r.envelope as unknown as CommandEnvelope }));
    const journal = Journal.replay(createLocationState(locationId, tableIds), entries, () => null);
    this.journals.set(locationId, { journal, tableKey });
    return journal;
  }

  private async pushJournal(tx: Tx, bridge: BridgeDevice, cursor: number, batch: NonNullable<PushInput['journal']>): Promise<ReplicationAck> {
    const { tenantId, locationId } = bridge;
    const journal = await this.journalFor(tx, tenantId, locationId, cursor);
    // Befehle erneut prüfen (OFF-021): ein ungültiger Befehl gilt als Abweichung, nicht als Lücke
    const entries: JournalEntry[] = [];
    const meta = new Map<number, { deviceIssuedAt: string; acceptedAt: string }>();
    let invalid: { atSeq: number; error: { code: string; details?: unknown } } | null = null;
    for (const e of batch.entries) {
      const parsed = parseEnvelope(e.envelope, { stamped: true });
      if (!parsed.ok) {
        invalid = { atSeq: e.locationSeq, error: parsed.error };
        break;
      }
      entries.push({ locationSeq: e.locationSeq, envelope: parsed.envelope });
      meta.set(e.locationSeq, { deviceIssuedAt: e.deviceIssuedAt, acceptedAt: e.acceptedAt });
    }
    const applied: { entry: JournalEntry; events: DomainEvent[] }[] = [];
    // Finanzzeilen je Eintrag aus dem Zustand direkt nach diesem Eintrag (Modul 3.4)
    const finance = emptyFinanceRows();
    let ack = receiveBatch(journal, { locationId, fromSeq: batch.fromSeq, entries }, (entry, events) => {
      applied.push({ entry, events });
      collectFinanceRows(finance, { tenantId, locationId }, journal.state, entry, events, meta.get(entry.locationSeq)!.acceptedAt);
    });
    if (ack.status === 'ok' && invalid && invalid.atSeq === journal.lastSeq + 1) ack = { status: 'diverged', ackUpToSeq: journal.lastSeq, atSeq: invalid.atSeq, error: invalid.error };

    if (applied.length > 0) {
      await tx.domainEvent.createMany({
        data: applied.map(({ entry }) => {
          const env = entry.envelope;
          const m = meta.get(entry.locationSeq)!;
          const orderId = 'orderId' in env.command && typeof env.command.orderId === 'string' ? env.command.orderId : null;
          return {
            tenantId, locationId, locationSeq: entry.locationSeq, eventId: env.eventId, commandType: env.command.type, orderId,
            actorId: env.actorId, approvedBy: env.approvedBy, deviceId: env.deviceId, envelope: env as unknown as Prisma.InputJsonValue,
            deviceIssuedAt: new Date(m.deviceIssuedAt), acceptedAt: new Date(m.acceptedAt),
          };
        }),
      });
      const orderIds = new Set(applied.flatMap(({ events }) => events.filter((ev) => ev.type === 'order.changed').map((ev) => ev.orderId)));
      for (const id of orderIds) await this.project(tx, tenantId, locationId, journal, id);
      await writeFinanceRows(tx, finance);
    }
    if (ack.status === 'diverged') {
      const bad = batch.entries.find((e) => e.locationSeq === ack.atSeq);
      await this.recordConflict(tx, bridge, 'journal', 'JOURNAL_DIVERGED', ack.atSeq, { error: ack.error, eventId: (bad?.envelope as { eventId?: unknown } | undefined)?.eventId ?? null, envelope: bad?.envelope ?? null });
    }
    return ack;
  }

  /** Bestellsicht aktualisieren (jederzeit aus domain_events neu aufbaubar). */
  private async project(tx: Tx, tenantId: string, locationId: string, journal: Journal, orderId: string) {
    const o = journal.state.orders[orderId];
    if (!o) return;
    const data = {
      number: o.number, serviceType: o.serviceType, status: o.status, tableIds: o.tableIds, guestCount: o.guestCount, ownerId: o.ownerId,
      openedAt: new Date(o.openedAt), lastActivityAt: new Date(o.lastActivityAt), lineCount: o.lines.length, totalCents: orderTotals(o).totalCents,
      state: o as unknown as Prisma.InputJsonValue, lastSeq: journal.lastSeq,
    };
    await tx.orderProjection.upsert({ where: { id: orderId }, create: { id: orderId, tenantId, locationId, ...data }, update: data });
  }

  private async pushAudit(tx: Tx, bridge: BridgeDevice, cursor: number, batch: NonNullable<PushInput['audit']>): Promise<AuditAck> {
    const { tenantId, locationId } = bridge;
    let last = cursor;
    let applied = 0;
    let skipped = 0;
    if (batch.fromSeq > last + 1) return { status: 'gap', ackUpToSeq: last, expectedFromSeq: last + 1 };
    for (const [i, e] of batch.entries.entries()) {
      if (e.seq !== batch.fromSeq + i) return { status: 'gap', ackUpToSeq: last, expectedFromSeq: last + 1 };
      if (e.seq <= last) {
        skipped++;
        continue;
      }
      await appendAudit(tx, {
        tenantId, source: 'bridge', locationId, deviceId: e.deviceId, actorEmployeeId: e.employeeId, approvedByEmployeeId: e.approvedBy,
        action: e.action, resourceType: e.resourceType, resourceId: e.resourceId, before: e.before, after: e.after, reason: e.reason,
        // ursprünglicher Zeitpunkt auf der Bridge (AUD-006); Verweis auf den Journal-Eintrag in der Korrelations-ID
        occurredAt: new Date(e.at), correlationId: e.locationSeq ? `bridge:${locationId}:j${e.locationSeq}` : `bridge:${locationId}:a${e.seq}`,
      });
      last = e.seq;
      applied++;
    }
    return { status: 'ok', ackUpToSeq: last, applied, skipped };
  }

  /** „Ausverkauft“: übernimmt nur Änderungen, die fachlich neuer sind als der Stand der Cloud. */
  private async pushSoldOut(tx: Tx, bridge: BridgeDevice, changes: PushInput['soldOut']) {
    const { tenantId, locationId } = bridge;
    let applied = 0;
    let ignored = 0;
    const sorted = [...changes].sort((a, b) => a.changedAt.localeCompare(b.changedAt));
    for (const c of sorted) {
      const at = new Date(c.changedAt);
      const product = await tx.product.findUnique({ where: { id: c.productId }, select: { id: true } });
      const row = product ? await tx.productAvailability.findUnique({ where: { productId_locationId: { productId: c.productId, locationId } } }) : null;
      if (!product || (row && row.updatedAt >= at)) {
        ignored++;
        continue;
      }
      const data = { soldOut: c.soldOut, soldOutAt: c.soldOut ? at : null, soldOutBy: c.soldOut ? c.changedBy : null, updatedAt: at };
      await tx.productAvailability.upsert({
        where: { productId_locationId: { productId: c.productId, locationId } },
        create: { tenantId, productId: c.productId, locationId, ...data },
        update: { ...data, version: { increment: 1 } },
      });
      applied++;
    }
    return { applied, ignored };
  }

  private async recordConflict(tx: Tx, bridge: BridgeDevice, stream: 'journal' | 'audit', kind: string, atSeq: number, details: unknown) {
    const r = await tx.syncConflict.createMany({
      data: [{ tenantId: bridge.tenantId, locationId: bridge.locationId, stream, kind, atSeq, details: details as Prisma.InputJsonValue }],
      skipDuplicates: true,
    });
    if (r.count === 1) {
      await appendAudit(tx, {
        tenantId: bridge.tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, action: 'sync.conflict.detected', resourceType: 'location',
        resourceId: bridge.locationId, after: { stream, kind, atSeq }, correlationId: `sync:${bridge.locationId}:${stream}:${atSeq}`,
      });
    }
  }

  // ------------------------------------------------------------------ Lebenszeichen
  async heartbeat(bridge: BridgeDevice, input: HeartbeatInput) {
    const now = new Date();
    const bridgeTime = new Date(input.bridgeTime);
    const clockSkewMs = bridgeTime.getTime() - now.getTime();
    await this.db.tenant(bridge.tenantId, async (tx) => {
      const data = {
        tenantId: bridge.tenantId, locationId: bridge.locationId, lastSeenAt: now, bridgeTime, appVersion: input.appVersion, journalSeq: input.journalSeq,
        cloudAckedSeq: input.cloudAckedSeq, auditBacklog: input.auditBacklog, masterDataVersion: input.masterDataVersion, printers: input.printers as Prisma.InputJsonValue,
      };
      await tx.bridgeHeartbeat.upsert({ where: { deviceId: bridge.deviceId }, create: { deviceId: bridge.deviceId, ...data }, update: data });
      await tx.device.update({ where: { id: bridge.deviceId }, data: { lastSeenAt: now, ...(input.appVersion ? { appVersion: input.appVersion } : {}) } });
    });
    return { serverTime: now.toISOString(), clockSkewMs };
  }

  // ------------------------------------------------------------------ Backoffice (MON-005…007, OFF-009)
  async bridges(tenantId: string, locationId: string | null) {
    return this.db.tenant(tenantId, async (tx) => {
      const devices = await tx.device.findMany({ where: { type: 'BRIDGE', ...(locationId ? { locationId } : {}) }, orderBy: { pairedAt: 'asc' } });
      const now = Date.now();
      const items = [];
      for (const d of devices) {
        const [hb, cursor, mdv, open] = await Promise.all([
          tx.bridgeHeartbeat.findUnique({ where: { deviceId: d.id } }),
          tx.syncCursor.findUnique({ where: { tenantId_locationId_stream: { tenantId, locationId: d.locationId, stream: 'journal' } } }),
          tx.masterDataVersion.findUnique({ where: { tenantId_locationId: { tenantId, locationId: d.locationId } } }),
          tx.syncConflict.count({ where: { locationId: d.locationId, resolvedAt: null } }),
        ]);
        const cloudSeq = cursor?.lastSeq ?? 0;
        items.push({
          deviceId: d.id, name: d.name, locationId: d.locationId, status: d.status,
          lastSeenAt: hb?.lastSeenAt.toISOString() ?? null,
          stale: d.status === 'ACTIVE' && (!hb || now - hb.lastSeenAt.getTime() > BRIDGE_STALE_MS),
          appVersion: hb?.appVersion ?? null, journalSeq: hb?.journalSeq ?? null, cloudSeq,
          backlog: hb ? Math.max(0, hb.journalSeq - cloudSeq) : null, auditBacklog: hb?.auditBacklog ?? null,
          masterDataVersion: hb?.masterDataVersion ?? null, currentMasterDataVersion: mdv?.version ?? null,
          clockSkewMs: hb ? hb.bridgeTime.getTime() - hb.lastSeenAt.getTime() : null,
          printers: (hb?.printers ?? []) as { printerId: string; state: 'OK' | 'ERROR' | 'UNKNOWN'; queued: number; failed: number; lastError: string | null }[],
          openConflicts: open,
        });
      }
      return { items };
    });
  }

  private conflictDto(c: { id: string; locationId: string; kind: string; stream: string; atSeq: number; details: unknown; createdAt: Date; resolvedAt: Date | null; resolvedBy: string | null; resolution: string | null }) {
    return {
      id: c.id, locationId: c.locationId, kind: c.kind, stream: c.stream as 'journal' | 'audit', atSeq: c.atSeq, details: c.details,
      createdAt: c.createdAt.toISOString(), resolvedAt: c.resolvedAt?.toISOString() ?? null, resolvedBy: c.resolvedBy, resolution: c.resolution,
    };
  }

  conflicts(tenantId: string, open: boolean | undefined) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.syncConflict.findMany({
        where: open === undefined ? {} : open ? { resolvedAt: null } : { NOT: { resolvedAt: null } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      return { items: rows.map((r) => this.conflictDto(r)) };
    });
  }

  /**
   * Markiert einen Konflikt als geklärt (OFF-009, auditiert). Die Daten selbst werden hier nicht
   * verändert: Geklärt wird außerhalb (z. B. Stammdaten korrigieren, Bridge neu abgleichen);
   * die automatische Auflösung folgt mit Phase 7.
   */
  resolveConflict(ctx: RequestContext, tenantId: string, id: string, resolution: string) {
    const actor = actorOf(ctx).actorUserId;
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.syncConflict.findUnique({ where: { id } });
      if (!c) throw notFound();
      if (c.resolvedAt) throw new ApiError(409, 'SYNC_CONFLICT_RESOLVED');
      const updated = await tx.syncConflict.update({ where: { id }, data: { resolvedAt: new Date(), resolvedBy: actor, resolution } });
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'sync.conflict.resolved', resourceType: 'sync_conflict', resourceId: id, locationId: c.locationId,
        before: { resolvedAt: null }, after: { resolution }, reason: resolution,
      });
      return this.conflictDto(updated);
    });
  }
}

class RetryableConflict extends Error {}
