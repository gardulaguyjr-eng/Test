import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { businessDate } from '@boho/domain';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion, mapUnique } from '../catalog/util.js';
import { checkFinanceIntegrity } from './integrity.js';
import { renderInvoicePdf } from '@boho/printing/node';
import type { ReceiptInvoice } from '@boho/printing';

type SequenceType = 'RECEIPT' | 'INVOICE' | 'CREDIT_NOTE';
interface RegisterFields { name: string; deviceIds: string[]; receiptPrinterId: string | null; drawerPrinterId: string | null; terminalId: string | null }
type RegisterRow = RegisterFields & { id: string; locationId: string; archivedAt: Date | null; version: number };

const registerDto = (r: RegisterRow) => ({
  id: r.id, locationId: r.locationId, name: r.name, deviceIds: r.deviceIds, receiptPrinterId: r.receiptPrinterId, drawerPrinterId: r.drawerPrinterId, terminalId: r.terminalId,
  archived: r.archivedAt !== null, version: r.version,
});
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const dbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

type InvoiceRow = {
  id: string; locationId: string; type: string; number: string | null; training: boolean; businessDate: Date; orderId: string | null; correctsId: string | null;
  totalGrossCents: number; totalTaxCents: number; tipCents: number; issuedAt: Date; hash: string;
};
const invoiceSummary = (i: InvoiceRow) => ({
  id: i.id, locationId: i.locationId, type: i.type as SequenceType, number: i.number, training: i.training, businessDate: isoDate(i.businessDate),
  orderId: i.orderId, correctsId: i.correctsId, totalGrossCents: i.totalGrossCents, totalTaxCents: i.totalTaxCents, tipCents: i.tipCents,
  issuedAt: i.issuedAt.toISOString(), hash: i.hash,
});

/**
 * Kassen, Nummernkreise und Belegarchiv in der Cloud (Modul 3.4). Belege, Zahlungen und
 * Kassenbewegungen entstehen nur auf der Bridge und kommen über den Abgleich; hier wird nur gelesen.
 */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // --- Kassen ---------------------------------------------------------------------------------
  listRegisters(tenantId: string, q: { locationId?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: (
        await tx.cashRegister.findMany({
          where: { ...(q.locationId ? { locationId: q.locationId } : {}), ...(q.includeArchived === 'true' ? {} : { archivedAt: null }) },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        })
      ).map(registerDto),
    }));
  }

  /** Geräte und Drucker am selben Standort; ein Gerät kassiert an höchstens einer aktiven Kasse. */
  private async assertRegister(tx: Tx, locationId: string, f: RegisterFields, selfId: string | null) {
    if (!(await tx.location.findUnique({ where: { id: locationId }, select: { id: true } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
    const issues: { path: string; code: string }[] = [];
    if (new Set(f.deviceIds).size !== f.deviceIds.length) issues.push({ path: 'deviceIds', code: 'duplicate' });
    const devices = await tx.device.findMany({ where: { id: { in: f.deviceIds }, locationId }, select: { id: true, type: true } });
    if (devices.length !== new Set(f.deviceIds).size || devices.some((d) => d.type === 'BRIDGE')) issues.push({ path: 'deviceIds', code: 'invalid' });
    const others = await tx.cashRegister.findMany({ where: { locationId, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) }, select: { deviceIds: true } });
    if (others.some((o) => o.deviceIds.some((d) => f.deviceIds.includes(d)))) issues.push({ path: 'deviceIds', code: 'assigned' });
    for (const field of ['receiptPrinterId', 'drawerPrinterId'] as const) {
      const id = f[field];
      if (id && !(await tx.printer.findFirst({ where: { id, locationId, archivedAt: null }, select: { id: true } }))) issues.push({ path: field, code: 'invalid' });
    }
    if (issues.length > 0) throw new ApiError(400, 'FINANCE_REGISTER_INVALID', issues);
  }

  createRegister(ctx: RequestContext, tenantId: string, input: RegisterFields & { locationId: string }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      await this.assertRegister(tx, input.locationId, input, null);
      const r = await tx.cashRegister.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = registerDto(r);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'cash_register.created', resourceType: 'cash_register', resourceId: r.id, after });
      return after;
    });
  }

  updateRegister(ctx: RequestContext, tenantId: string, id: string, input: Partial<RegisterFields> & { version: number; archived?: boolean }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const cur = await tx.cashRegister.findUnique({ where: { id } });
      if (!cur) throw notFound();
      assertVersion(cur.version, input.version);
      const { version: _v, archived, ...fields } = input;
      const next = { name: fields.name ?? cur.name, deviceIds: fields.deviceIds ?? cur.deviceIds, receiptPrinterId: fields.receiptPrinterId !== undefined ? fields.receiptPrinterId : cur.receiptPrinterId, drawerPrinterId: fields.drawerPrinterId !== undefined ? fields.drawerPrinterId : cur.drawerPrinterId, terminalId: fields.terminalId !== undefined ? fields.terminalId : cur.terminalId };
      if (archived !== true) await this.assertRegister(tx, cur.locationId, next, id);
      const r = await tx.cashRegister.update({ where: { id }, data: { ...next, ...archiveData(archived), updatedBy: actor, version: { increment: 1 } } });
      const after = registerDto(r);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'cash_register.updated', resourceType: 'cash_register', resourceId: id, before: registerDto(cur), after });
      return after;
    });
  }

  // --- Nummernkreise (INV-004) ----------------------------------------------------------------
  private async sequenceDto(tx: Tx, s: { id: string; locationId: string; type: SequenceType; prefix: string; archivedAt: Date | null; createdAt: Date }) {
    const [count, last] = await Promise.all([
      tx.invoice.count({ where: { sequenceId: s.id } }),
      tx.invoice.findFirst({ where: { sequenceId: s.id }, orderBy: { sequenceNo: 'desc' }, select: { number: true } }),
    ]);
    return { id: s.id, locationId: s.locationId, type: s.type, prefix: s.prefix, archived: s.archivedAt !== null, createdAt: s.createdAt.toISOString(), issuedCount: count, lastNumber: last?.number ?? null };
  }

  listSequences(tenantId: string, q: { locationId?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.numberSequence.findMany({
        where: { ...(q.locationId ? { locationId: q.locationId } : {}), ...(q.includeArchived === 'true' ? {} : { archivedAt: null }) },
        orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
      });
      return { items: await Promise.all(rows.map((s) => this.sequenceDto(tx, s))) };
    });
  }

  /**
   * Neuer Nummernkreis. Ein aktiver Kreis derselben Art wird nur mit `replaceActive` archiviert;
   * ein Präfix ist je Standort einmalig, damit Belegnummern nie doppelt vorkommen.
   */
  createSequence(ctx: RequestContext, tenantId: string, input: { locationId: string; type: SequenceType; prefix: string; replaceActive: boolean }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      if (!(await tx.location.findUnique({ where: { id: input.locationId }, select: { id: true } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      const active = await tx.numberSequence.findFirst({ where: { locationId: input.locationId, type: input.type, archivedAt: null } });
      if (active && !input.replaceActive) throw conflict('FINANCE_SEQUENCE_ACTIVE', { sequenceId: active.id });
      // Präfix-Eindeutigkeit auch gegenüber anderen Belegarten (Nummern sind je Standort eindeutig)
      if (await tx.numberSequence.findFirst({ where: { locationId: input.locationId, prefix: input.prefix }, select: { id: true } })) throw conflict('FINANCE_SEQUENCE_PREFIX_TAKEN');
      if (active) {
        await tx.numberSequence.update({ where: { id: active.id }, data: { archivedAt: new Date(), archivedBy: actor as string } });
      }
      const s = await mapUnique(
        () => tx.numberSequence.create({ data: { tenantId, locationId: input.locationId, type: input.type, prefix: input.prefix, createdBy: actor } }),
        { prefix: 'FINANCE_SEQUENCE_PREFIX_TAKEN', type: 'FINANCE_SEQUENCE_ACTIVE' },
      );
      const after = await this.sequenceDto(tx, s);
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'number_sequence.created', resourceType: 'number_sequence', resourceId: s.id,
        before: active ? { replacedSequenceId: active.id, prefix: active.prefix } : null, after,
      });
      return after;
    });
  }

  // --- Belegarchiv (INV-020) ------------------------------------------------------------------
  /**
   * Belege eines Zeitraums. Wer `invoice.view` nur für den laufenden Geschäftstag hat (Service),
   * sieht nur Belege dieses Tages am angegebenen Standort.
   */
  listInvoices(
    ctx: RequestContext,
    tenantId: string,
    q: { locationId?: string; from: string; to: string; type?: SequenceType; orderId?: string; includeTraining: 'true' | 'false'; limit: number },
  ) {
    return this.db.tenant(tenantId, async (tx) => {
      const range = await this.visibleRange(tx, ctx, q.locationId, q.from, q.to);
      if (!range) return { items: [], truncated: false };
      const rows = await tx.invoice.findMany({
        where: {
          ...(q.locationId ? { locationId: q.locationId } : {}),
          businessDate: { gte: dbDate(range.from), lte: dbDate(range.to) },
          ...(q.type ? { type: q.type } : {}),
          ...(q.orderId ? { orderId: q.orderId } : {}),
          ...(q.includeTraining === 'true' ? {} : { training: false }),
        },
        orderBy: [{ issuedAt: 'asc' }, { locationSeq: 'asc' }],
        take: q.limit + 1,
      });
      return { items: rows.slice(0, q.limit).map(invoiceSummary), truncated: rows.length > q.limit };
    });
  }

  getInvoice(ctx: RequestContext, tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const i = await tx.invoice.findUnique({ where: { id } });
      if (!i) throw notFound();
      const d = isoDate(i.businessDate);
      if (!(await this.visibleRange(tx, ctx, i.locationId, d, d))) throw notFound();
      const credits = await tx.invoice.findMany({ where: { correctsId: id }, orderBy: { locationSeq: 'asc' }, select: { id: true } });
      return { ...invoiceSummary(i), previousHash: i.previousHash, snapshot: i.snapshot as never, creditNoteIds: credits.map((c) => c.id) };
    });
  }

  /**
   * PDF eines archivierten Belegs (INV-008). Inhalt ausschließlich aus dem unveränderten Snapshot; jede so
   * erzeugte PDF ist als Kopie gekennzeichnet (INV-012). Gleiche Sichtbarkeitsregeln wie die Belegansicht.
   */
  async invoicePdf(ctx: RequestContext, tenantId: string, id: string, locale?: 'fr' | 'de' | 'en') {
    const data = await this.db.tenant(tenantId, async (tx) => {
      const i = await tx.invoice.findUnique({ where: { id } });
      if (!i) throw notFound();
      const d = isoDate(i.businessDate);
      if (!(await this.visibleRange(tx, ctx, i.locationId, d, d))) throw notFound();
      const snap = i.snapshot as unknown as ReceiptInvoice & { locale: string; order: (ReceiptInvoice['order'] & { tableIds?: string[] }) | null };
      const tableIds = snap.order?.tableIds ?? [];
      const [loc, tables] = await Promise.all([
        tx.location.findUnique({ where: { id: i.locationId }, select: { timezone: true } }),
        tableIds.length ? tx.diningTable.findMany({ where: { id: { in: tableIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
      ]);
      const names = tableIds.map((t) => tables.find((x) => x.id === t)?.name ?? '').filter(Boolean);
      return { snap, hash: i.hash, number: i.number, timeZone: loc?.timezone ?? 'Europe/Luxembourg', tableNames: names };
    });
    const lang = locale ?? (['fr', 'de', 'en'].includes(data.snap.locale) ? (data.snap.locale as 'fr' | 'de' | 'en') : 'fr');
    const pdf = await renderInvoicePdf(data.snap, { locale: lang, timeZone: data.timeZone, hash: data.hash, tableNames: data.tableNames, copy: true });
    const fileName = `${(data.number ?? id).replace(/[^A-Za-z0-9-]/g, '_')}.pdf`;
    return { pdf, fileName };
  }

  /** Sichtbarer Zeitraum nach der Einschränkung `currentBusinessDayOnly` (PERM-004); null = nichts sichtbar */
  private async visibleRange(tx: Tx, ctx: RequestContext, locationId: string | undefined, from: string, to: string): Promise<{ from: string; to: string } | null> {
    const c = ctx.permissions?.constraintsFor('invoice.view');
    if (!c?.currentBusinessDayOnly) return { from, to };
    if (!locationId) return null;
    const loc = await tx.location.findUnique({ where: { id: locationId }, select: { timezone: true, businessDayCutoff: true } });
    if (!loc) return null;
    const today = businessDate(new Date(), loc.timezone, loc.businessDayCutoff);
    return from <= today && today <= to ? { from: today, to: today } : null;
  }

  integrity(tenantId: string, locationId?: string) {
    return this.db.tenant(tenantId, (tx) => checkFinanceIntegrity(tx, tenantId, locationId), { timeoutMs: 120_000 });
  }
}
