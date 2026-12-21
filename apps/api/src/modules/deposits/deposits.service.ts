import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import {
  depositLiability,
  depositView,
  DepositError,
  generateDepositReference,
  isValidDepositReference,
  normalizeDepositReference,
  formatDepositReference,
  planDepositApply,
  planDepositCancel,
  planDepositReceive,
  planDepositRefund,
  planDepositReverseApply,
  type DepositEntry,
  type DepositPlan,
} from '@boho/domain';
import { ApiError, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId } from '../catalog/util.js';

type BridgeCtx = { tenantId: string; locationId: string; deviceId: string; correlationId: string };
type DepositRow = { id: string; reference: string; requiredCents: number; dueDate: Date | null; guestName: string; guestEmail: string | null; note: string | null; locationId: string | null; createdAt: Date };
type EntryRow = { id: string; type: string; amountCents: number; method: string | null; externalReference: string | null; idempotencyKey: string; reverses: string | null; reason: string | null; locationId: string | null; paymentId: string | null; at: Date };

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const dbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const ORDER = [{ at: 'asc' as const }, { id: 'asc' as const }];
const toEntry = (e: EntryRow): DepositEntry => ({ type: e.type as DepositEntry['type'], amountCents: e.amountCents, at: e.at.toISOString(), idempotencyKey: e.idempotencyKey, reverses: e.reverses });
/** Steuerliche Behandlung (DEP-013, DEC-065); einzige umgesetzte Variante */
const TAX_TREATMENT = 'ON_FINAL_INVOICE' as const;

/**
 * Anzahlungen in der Cloud (Modul 3.7, DEC-064: nur online).
 *
 * Der Stand steht nur im Ledger (DEP-008). Jede Buchung läuft in einer Transaktion mit Zeilensperre
 * auf der Anzahlung; ein Datenbank-Trigger verhindert zusätzlich ein negatives Guthaben. Jede
 * Änderung wird auditiert (DEP-009). Die Referenz (DEP-003) ist der Verwendungszweck der Überweisung.
 */
@Injectable()
export class DepositsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ Lesen
  /** Neueste zuerst; mit Statusfilter kann eine Seite kürzer sein als `limit` (Status ergibt sich aus dem Ledger) */
  async list(tenantId: string, q: { limit: number; before?: string; status?: string }) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.deposit.findMany({ where: q.before ? { createdAt: { lt: new Date(q.before) } } : {}, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit, include: { entries: { orderBy: ORDER } } });
      const items = rows.map((d) => this.dto(d, d.entries)).filter((d) => !q.status || d.status === q.status);
      return { items, nextBefore: rows.length === q.limit ? rows.at(-1)!.createdAt.toISOString() : null };
    });
  }

  async detail(tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const d = await tx.deposit.findUnique({ where: { id }, include: { entries: { orderBy: ORDER } } });
      if (!d) throw notFound();
      return this.detailDto(d, d.entries);
    });
  }

  /** Offene Anzahlungen zu einem Stichtag (DEP-011); Ende des Kalendertags in UTC, Geschäftstag folgt mit 3.9 */
  async liability(tenantId: string, date: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const asOf = new Date(`${date}T23:59:59.999Z`);
      const deposits = await tx.deposit.findMany({ where: { createdAt: { lte: asOf } }, include: { entries: { where: { at: { lte: asOf } }, orderBy: ORDER } } });
      const r = depositLiability(deposits.map((d) => ({ requiredCents: d.requiredCents, entries: d.entries.map(toEntry) })), asOf.toISOString());
      return { asOfDate: date, openCount: r.count, openCents: r.balanceCents, awaitingCents: r.awaitingCents, taxTreatment: TAX_TREATMENT };
    });
  }

  // ------------------------------------------------------------------ Backoffice
  /** Anlage mit eindeutiger Referenz (DEP-003); idempotent über den Schlüssel der Anlage */
  async create(ctx: RequestContext, tenantId: string, b: { idempotencyKey: string; requiredCents: number; dueDate: string | null; guestName: string; guestEmail: string | null; note: string | null; locationId: string | null }) {
    return this.db.tenant(tenantId, async (tx) => {
      const prior = await tx.deposit.findUnique({ where: { tenantId_createKey: { tenantId, createKey: b.idempotencyKey } }, include: { entries: { orderBy: ORDER } } });
      if (prior) {
        if (prior.requiredCents !== b.requiredCents || prior.guestName !== b.guestName) throw new ApiError(409, 'DEPOSIT_IDEMPOTENCY_MISMATCH', { idempotencyKey: b.idempotencyKey });
        return this.detailDto(prior, prior.entries);
      }
      if (b.locationId && !(await tx.location.findUnique({ where: { id: b.locationId }, select: { id: true } }))) throw new ApiError(400, 'VALIDATION_FAILED', { field: 'locationId' });
      let reference = '';
      for (let i = 0; i < 5 && !reference; i++) {
        const candidate = generateDepositReference();
        if (!(await tx.deposit.findUnique({ where: { tenantId_reference: { tenantId, reference: candidate } }, select: { id: true } }))) reference = candidate;
      }
      if (!reference) throw new ApiError(503, 'DEPOSIT_REFERENCE_UNAVAILABLE');
      const d = await tx.deposit.create({
        data: { tenantId, reference, requiredCents: b.requiredCents, dueDate: b.dueDate ? dbDate(b.dueDate) : null, guestName: b.guestName, guestEmail: b.guestEmail, note: b.note, locationId: b.locationId, createKey: b.idempotencyKey, createdBy: actorId(ctx) },
        include: { entries: true },
      });
      // Name und E-Mail nicht ins Audit (Datenminimierung)
      await this.audit.write(tx, { tenantId, locationId: b.locationId, actorUserId: actorId(ctx), action: 'deposit.create', resourceType: 'deposit', resourceId: d.id, after: { reference, requiredCents: b.requiredCents, dueDate: b.dueDate }, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
      return this.detailDto(d, d.entries);
    });
  }

  /** Manuelle Zuordnung eines Zahlungseingangs (DEP-004 manuell: Überweisung, externe Zahlung) */
  receive(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; amountCents: number; method: string; externalReference: string | null; reason: string | null }) {
    return this.book(ctx, tenantId, id, 'deposit.receive', { method: b.method, externalReference: b.externalReference, reason: b.reason }, (d, entries, at) =>
      planDepositReceive(d.requiredCents, entries, { amountCents: b.amountCents, at, idempotencyKey: b.idempotencyKey }),
    );
  }

  /** Teil- oder Vollerstattung (DEP-006); Grenze je Rolle wie bei Gutscheinen */
  refund(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; amountCents: number; method: string; externalReference: string | null; reason: string }) {
    const max = ctx.permissions?.constraintsFor('deposit.refund')?.maxAmountCents;
    if (max !== undefined && b.amountCents > max) throw new ApiError(403, 'FORBIDDEN', { permission: 'deposit.refund', maxAmountCents: max });
    return this.book(ctx, tenantId, id, 'deposit.refund', { method: b.method, externalReference: b.externalReference, reason: b.reason }, (d, entries, at) =>
      planDepositRefund(d.requiredCents, entries, { amountCents: b.amountCents, at, idempotencyKey: b.idempotencyKey }),
    );
  }

  cancel(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; reason: string }) {
    return this.book(ctx, tenantId, id, 'deposit.cancel', { method: null, externalReference: null, reason: b.reason }, (d, entries, at) => planDepositCancel(d.requiredCents, entries, { at, idempotencyKey: b.idempotencyKey }));
  }

  /** Gastangaben berichtigen; Betrag, Referenz und Ledger bleiben unberührt */
  updateParty(ctx: RequestContext, tenantId: string, id: string, b: { guestName?: string; guestEmail?: string | null; note?: string | null }) {
    return this.db.tenant(tenantId, async (tx) => {
      if (!(await tx.deposit.findUnique({ where: { id }, select: { id: true } }))) throw notFound();
      const d = await tx.deposit.update({ where: { id }, data: b, include: { entries: { orderBy: ORDER } } });
      await this.audit.write(tx, { tenantId, actorUserId: actorId(ctx), action: 'deposit.party.update', resourceType: 'deposit', resourceId: id, after: { fields: Object.keys(b) }, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
      return this.detailDto(d, d.entries);
    });
  }

  // ------------------------------------------------------------------ Kasse über die Bridge
  /** Nachschlagen vor der Verrechnung: Name zur Bestätigung durch das Personal */
  async lookupForBridge(bridge: BridgeCtx, reference: string) {
    return this.db.tenant(bridge.tenantId, async (tx) => {
      const d = await this.byReference(tx, bridge.tenantId, reference);
      if (!d) throw new ApiError(404, 'DEPOSIT_NOT_FOUND');
      const v = depositView(d.requiredCents, d.entries.map(toEntry));
      return { depositId: d.id, reference: d.reference, guestName: d.guestName, status: v.status, balanceCents: v.balanceCents };
    });
  }

  /**
   * Verrechnung an der Kasse als Zahlungsart DEPOSIT (DEP-005). Die Zahlungs-ID der Kasse ist der
   * Idempotenzschlüssel: eine Wiederholung nach verlorener Antwort bucht nicht doppelt.
   */
  async applyForBridge(bridge: BridgeCtx, b: { paymentId: string; billId: string; employeeId: string; reference: string; amountCents: number }) {
    const { tenantId } = bridge;
    return this.db.tenant(tenantId, async (tx) => {
      const d = await this.byReference(tx, tenantId, b.reference);
      if (!d) throw new ApiError(404, 'DEPOSIT_NOT_FOUND');
      const prior = await tx.depositEntry.findFirst({ where: { type: 'APPLY', idempotencyKey: b.paymentId } });
      if (prior && prior.depositId !== d.id) throw new ApiError(409, 'DEPOSIT_IDEMPOTENCY_MISMATCH', { paymentId: b.paymentId });
      await tx.$queryRaw`SELECT "id" FROM "deposits" WHERE "id" = ${d.id}::uuid FOR UPDATE`;
      const rows = await tx.depositEntry.findMany({ where: { depositId: d.id }, orderBy: ORDER });
      const at = new Date();
      const plan = guard(() => planDepositApply(d.requiredCents, rows.map(toEntry), { amountCents: b.amountCents, at: at.toISOString(), idempotencyKey: b.paymentId }));
      if (plan.created) {
        await tx.depositEntry.create({ data: { tenantId, depositId: d.id, type: 'APPLY', amountCents: plan.entry.amountCents, idempotencyKey: b.paymentId, locationId: bridge.locationId, paymentId: b.paymentId, at } });
        await this.audit.write(tx, {
          tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, actorEmployeeId: b.employeeId, action: 'deposit.apply', resourceType: 'deposit', resourceId: d.id,
          after: { amountCents: b.amountCents, paymentId: b.paymentId, billId: b.billId, reference: d.reference }, correlationId: bridge.correlationId,
        });
      }
      const all = await tx.depositEntry.findMany({ where: { depositId: d.id }, orderBy: ORDER });
      return this.applicationDto(d.id, d.reference, b.paymentId, all);
    });
  }

  async applicationForBridge(bridge: { tenantId: string }, paymentId: string) {
    return this.db.tenant(bridge.tenantId, async (tx) => {
      const e = await tx.depositEntry.findFirst({ where: { type: 'APPLY', idempotencyKey: paymentId }, include: { deposit: { select: { reference: true } } } });
      if (!e) throw new ApiError(404, 'DEPOSIT_APPLICATION_NOT_FOUND');
      const all = await tx.depositEntry.findMany({ where: { depositId: e.depositId }, orderBy: ORDER });
      return this.applicationDto(e.depositId, e.deposit.reference, paymentId, all);
    });
  }

  /** Verrechnung aufheben, wenn die Zahlung an der Kasse storniert wurde; idempotent */
  async reverseForBridge(bridge: BridgeCtx, paymentId: string) {
    return this.db.tenant(bridge.tenantId, async (tx) => {
      const e = await tx.depositEntry.findFirst({ where: { type: 'APPLY', idempotencyKey: paymentId }, include: { deposit: { select: { reference: true } } } });
      if (!e) throw new ApiError(404, 'DEPOSIT_APPLICATION_NOT_FOUND');
      await tx.$queryRaw`SELECT "id" FROM "deposits" WHERE "id" = ${e.depositId}::uuid FOR UPDATE`;
      const rows = await tx.depositEntry.findMany({ where: { depositId: e.depositId }, orderBy: ORDER });
      const at = new Date();
      const plan = guard(() => planDepositReverseApply(rows.map(toEntry), { applicationKey: paymentId, at: at.toISOString(), idempotencyKey: `reverse:${paymentId}` }));
      if (plan.created) {
        await tx.depositEntry.create({ data: { tenantId: bridge.tenantId, depositId: e.depositId, type: 'REVERSE_APPLY', amountCents: plan.entry.amountCents, idempotencyKey: plan.entry.idempotencyKey, reverses: paymentId, locationId: bridge.locationId, paymentId, at, reason: 'payment.voided' } });
        await this.audit.write(tx, { tenantId: bridge.tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, action: 'deposit.apply.reversed', resourceType: 'deposit', resourceId: e.depositId, after: { amountCents: plan.entry.amountCents, paymentId }, correlationId: bridge.correlationId });
      }
      const all = await tx.depositEntry.findMany({ where: { depositId: e.depositId }, orderBy: ORDER });
      return this.applicationDto(e.depositId, e.deposit.reference, paymentId, all);
    });
  }

  // ------------------------------------------------------------------ intern
  private async byReference(tx: Tx, tenantId: string, input: string) {
    const normalized = normalizeDepositReference(input);
    if (!isValidDepositReference(normalized)) return null;
    return tx.deposit.findUnique({ where: { tenantId_reference: { tenantId, reference: formatDepositReference(normalized) } }, include: { entries: { orderBy: ORDER } } });
  }

  private applicationDto(depositId: string, reference: string, paymentId: string, entries: EntryRow[]) {
    const apply = entries.find((e) => e.type === 'APPLY' && e.idempotencyKey === paymentId)!;
    return { paymentId, depositId, reference, amountCents: -apply.amountCents, balanceAfterCents: entries.reduce((s, e) => s + e.amountCents, 0), reversed: entries.some((e) => e.type === 'REVERSE_APPLY' && e.reverses === paymentId) };
  }

  private async book(ctx: RequestContext, tenantId: string, id: string, action: string, extra: { method: string | null; externalReference: string | null; reason: string | null }, plan: (d: { requiredCents: number }, entries: DepositEntry[], at: string) => DepositPlan) {
    return this.db.tenant(tenantId, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string; requiredCents: number }[]>`SELECT "id", "requiredCents" FROM "deposits" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound();
      const d = locked[0]!;
      const rows = await tx.depositEntry.findMany({ where: { depositId: id }, orderBy: ORDER });
      const before = depositView(d.requiredCents, rows.map(toEntry));
      const at = new Date();
      const result = guard(() => plan(d, rows.map(toEntry), at.toISOString()));
      if (result.created) {
        const e = result.entry;
        await tx.depositEntry.create({ data: { tenantId, depositId: id, type: e.type, amountCents: e.amountCents, method: extra.method, externalReference: extra.externalReference, idempotencyKey: e.idempotencyKey, reason: extra.reason, at, createdBy: actorId(ctx), locationId: ctx.locationId ?? null } });
        const after = depositView(d.requiredCents, [...rows.map(toEntry), e]);
        await this.audit.write(tx, {
          tenantId, locationId: ctx.locationId ?? null, actorUserId: actorId(ctx), action, resourceType: 'deposit', resourceId: id,
          before: { status: before.status, balanceCents: before.balanceCents }, after: { status: after.status, balanceCents: after.balanceCents, amountCents: e.amountCents, method: extra.method },
          reason: extra.reason, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
        });
      }
      const full = await tx.deposit.findUniqueOrThrow({ where: { id }, include: { entries: { orderBy: ORDER } } });
      return this.detailDto(full, full.entries);
    });
  }

  private dto(d: DepositRow, entries: EntryRow[]) {
    const v = depositView(d.requiredCents, entries.map(toEntry));
    return {
      id: d.id, reference: d.reference, status: v.status, requiredCents: d.requiredCents, receivedCents: v.receivedCents, appliedCents: v.appliedCents, refundedCents: v.refundedCents,
      balanceCents: v.balanceCents, outstandingCents: v.outstandingCents, dueDate: isoDate(d.dueDate), guestName: d.guestName, locationId: d.locationId, createdAt: d.createdAt.toISOString(),
    };
  }

  private detailDto(d: DepositRow, entries: EntryRow[]) {
    return {
      ...this.dto(d, entries), guestEmail: d.guestEmail, note: d.note, taxTreatment: TAX_TREATMENT,
      entries: entries.map((e) => ({ id: e.id, type: e.type as DepositEntry['type'], amountCents: e.amountCents, method: e.method, externalReference: e.externalReference, reason: e.reason, locationId: e.locationId, paymentId: e.paymentId, at: e.at.toISOString() })),
    };
  }
}

/** Fachfehler des Ledgers → 409 mit stabilem Code */
function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof DepositError) throw new ApiError(409, e.code, e.details);
    throw e;
  }
}
