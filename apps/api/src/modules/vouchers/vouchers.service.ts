import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import {
  businessDate,
  generateVoucherCode,
  isValidImportedCode,
  isValidVoucherCode,
  normalizeVoucherCode,
  planBlock,
  planCancel,
  planExtend,
  planIssue,
  planRedeem,
  planReverseRedeem,
  planRefund,
  voucherLast4,
  voucherLiability,
  voucherValidUntil,
  voucherView,
  VoucherError,
  type PlanResult,
  type VoucherEntry,
} from '@boho/domain';
import { ApiError, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { RateLimitService } from '../../infra/rate-limit.service.js';
import { SecurityService } from '../../infra/security.service.js';
import { actorId } from '../catalog/util.js';

type VoucherRow = {
  id: string; locationId: string | null; codeLast4: string; kind: string; purpose: string; source: string; saleInvoiceId: string | null;
  buyerName: string | null; buyerEmail: string | null; recipientName: string | null; recipientEmail: string | null; message: string | null; createdAt: Date;
};
type EntryRow = { id: string; type: string; amountCents: number; validUntil: Date | null; idempotencyKey: string; reverses: string | null; at: Date; reason: string | null; locationId: string | null; invoiceId: string | null; paymentId: string | null };

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const dbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const toEntry = (e: EntryRow): VoucherEntry => ({ type: e.type as VoucherEntry['type'], amountCents: e.amountCents, at: e.at.toISOString(), validUntil: isoDate(e.validUntil), idempotencyKey: e.idempotencyKey, reverses: e.reverses });

/** Fehlversuche je Benutzer, bevor die Prüfung gesperrt wird (VOU-014) */
export const VOUCHER_LOOKUP_FAILURES = 5;
export const VOUCHER_LOOKUP_LOCK_SECONDS = 15 * 60;

/**
 * Gutscheine in der Cloud (Modul 3.6a, DEC-064: Gutscheine nur online).
 *
 * Der Wert steht nur im Ledger. Jede Buchung läuft in einer Transaktion mit Zeilensperre auf dem
 * Gutschein; zusätzlich verhindert ein Datenbank-Trigger einen negativen Restwert. Codes werden
 * als HMAC gesucht und verschlüsselt gespeichert; Antworten enthalten nur die letzten vier Zeichen.
 */
@Injectable()
export class VouchersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SecurityService) private readonly security: SecurityService,
    @Inject(RateLimitService) private readonly rateLimit: RateLimitService,
  ) {}

  // ------------------------------------------------------------------ Code
  codeHash(tenantId: string, code: string): string {
    return createHmac('sha256', this.security.config.VOUCHER_CODE_HASH_KEY).update(`${tenantId}:${normalizeVoucherCode(code)}`).digest('hex');
  }
  encryptCode(tenantId: string, code: string): string {
    return this.security.cipher.encrypt(normalizeVoucherCode(code), `voucher:${tenantId}`);
  }

  // ------------------------------------------------------------------ Lesen
  async list(tenantId: string, q: { limit: number; before?: string }) {
    return this.db.tenant(tenantId, async (tx) => {
      const today = await this.today(tx);
      const rows = await tx.voucher.findMany({
        where: q.before ? { createdAt: { lt: new Date(q.before) } } : {},
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit,
        include: { entries: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } },
      });
      return { items: rows.map((v) => this.dto(v, v.entries, today)), nextBefore: rows.length === q.limit ? rows.at(-1)!.createdAt.toISOString() : null };
    });
  }

  async detail(ctx: RequestContext, tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const v = await tx.voucher.findUnique({ where: { id }, include: { entries: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } });
      if (!v) throw notFound();
      return this.detailDto(v, v.entries, await this.today(tx));
    });
  }

  /** Prüfung eines vollständigen Codes (VOU-014, SEC-022): Sperre nach Fehlversuchen, jede Prüfung im Audit */
  async lookup(ctx: RequestContext, tenantId: string, code: string) {
    const subject = `${tenantId}:${actorId(ctx) ?? ctx.ip}`;
    await this.rateLimit.peek('voucher-lookup-fail', subject, VOUCHER_LOOKUP_FAILURES);
    const normalized = normalizeVoucherCode(code);
    const plausible = isValidVoucherCode(normalized) || isValidImportedCode(normalized);
    const found = await this.db.tenant(tenantId, async (tx) => {
      const v = plausible ? await tx.voucher.findUnique({ where: { tenantId_codeHash: { tenantId, codeHash: this.codeHash(tenantId, normalized) } }, include: { entries: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } }) : null;
      // nur die letzten vier Zeichen ins Audit, nie der Code (SEC-019)
      await this.audit.write(tx, { tenantId, actorUserId: actorId(ctx), action: 'voucher.lookup', resourceType: 'voucher', resourceId: v?.id ?? null, after: { found: Boolean(v), last4: voucherLast4(normalized) }, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
      return v ? this.detailDto(v, v.entries, await this.today(tx)) : null;
    });
    if (!found) {
      await this.rateLimit.hit('voucher-lookup-fail', subject, 1_000, VOUCHER_LOOKUP_LOCK_SECONDS);
      // keine Auskunft, ob ein Code falsch formatiert oder unbekannt ist
      throw new ApiError(404, 'VOUCHER_NOT_FOUND');
    }
    return found;
  }

  async liability(tenantId: string, date: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const loc = await tx.location.findFirst({ orderBy: { createdAt: 'asc' } });
      // Stichtag bis Ende des Kalendertags (UTC-Grenze genügt für den Ledger-Schnitt; Geschäftstag folgt mit 3.9)
      const asOf = new Date(`${date}T23:59:59.999Z`).toISOString();
      const entries = await tx.voucherEntry.findMany({ where: { at: { lte: new Date(asOf) } }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      const byVoucher = new Map<string, VoucherEntry[]>();
      for (const e of entries) byVoucher.set(e.voucherId, [...(byVoucher.get(e.voucherId) ?? []), toEntry(e)]);
      void loc;
      return voucherLiability([...byVoucher.values()], date, asOf);
    });
  }

  // ------------------------------------------------------------------ Buchungen aus dem Backoffice
  extend(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; validUntil: string; reason: string }) {
    return this.book(ctx, tenantId, id, 'voucher.extend', b.reason, (entries, today, at) => planExtend(entries, { validUntil: b.validUntil, today, at, idempotencyKey: b.idempotencyKey }));
  }
  cancel(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; reason: string }) {
    return this.book(ctx, tenantId, id, 'voucher.cancel', b.reason, (entries, today, at) => planCancel(entries, { today, at, idempotencyKey: b.idempotencyKey }));
  }
  refund(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; amountCents: number; reason: string }) {
    const max = ctx.permissions?.constraintsFor('voucher.refund')?.maxAmountCents;
    if (max !== undefined && b.amountCents > max) throw new ApiError(403, 'FORBIDDEN', { permission: 'voucher.refund', maxAmountCents: max });
    return this.book(ctx, tenantId, id, 'voucher.refund', b.reason, async (entries, today, at, tx) =>
      planRefund(entries, { amountCents: b.amountCents, allowed: await this.setting(tx, 'voucher.refundAllowed', false), today, at, idempotencyKey: b.idempotencyKey }),
    );
  }
  block(ctx: RequestContext, tenantId: string, id: string, b: { idempotencyKey: string; block: boolean; reason: string }) {
    return this.book(ctx, tenantId, id, b.block ? 'voucher.block' : 'voucher.unblock', b.reason, (entries, today, at) => planBlock(entries, { block: b.block, today, at, idempotencyKey: b.idempotencyKey }));
  }

  /** Käufer-/Empfängerangaben berichtigen (PRV, VOU-013); Wert und Code bleiben unberührt */
  updateParty(ctx: RequestContext, tenantId: string, id: string, b: Partial<Record<'buyerName' | 'buyerEmail' | 'recipientName' | 'recipientEmail' | 'message', string | null>>) {
    return this.db.tenant(tenantId, async (tx) => {
      const v = await tx.voucher.findUnique({ where: { id } });
      if (!v) throw notFound();
      const updated = await tx.voucher.update({ where: { id }, data: b, include: { entries: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } });
      // personenbezogene Werte nicht ins Audit, nur welche Felder sich änderten (Datenminimierung)
      await this.audit.write(tx, { tenantId, actorUserId: actorId(ctx), action: 'voucher.party.update', resourceType: 'voucher', resourceId: id, after: { fields: Object.keys(b) }, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
      return this.detailDto(updated, updated.entries, await this.today(tx));
    });
  }

  /** Import mit Originalcode und Restwert als Eröffnungsbuchung (VOU-016, MIG-005); wiederholbar */
  async import(ctx: RequestContext, tenantId: string, b: { items: { code: string; balanceCents: number; validUntil: string; kind: 'FIXED' | 'OPEN'; recipientName: string | null }[]; reason: string }) {
    return this.db.tenant(
      tenantId,
      async (tx) => {
        const purpose = await this.setting<'SINGLE' | 'MULTI'>(tx, 'voucher.purpose', 'MULTI');
        let created = 0;
        let existing = 0;
        const errors: { index: number; code: string }[] = [];
        const seen = new Set<string>();
        for (const [index, item] of b.items.entries()) {
          const code = normalizeVoucherCode(item.code);
          if (!isValidVoucherCode(code) && !isValidImportedCode(code)) {
            errors.push({ index, code: 'VOUCHER_CODE_INVALID' });
            continue;
          }
          const hash = this.codeHash(tenantId, code);
          if (seen.has(hash)) {
            errors.push({ index, code: 'VOUCHER_CODE_TAKEN' });
            continue;
          }
          seen.add(hash);
          const prior = await tx.voucher.findUnique({ where: { tenantId_codeHash: { tenantId, codeHash: hash } }, include: { entries: true } });
          if (prior) {
            const same = prior.source === 'IMPORT' && prior.entries.some((e) => e.type === 'IMPORT' && e.amountCents === item.balanceCents);
            if (same) existing++;
            else errors.push({ index, code: 'VOUCHER_CODE_TAKEN' });
            continue;
          }
          const at = new Date();
          const plan = planIssue([], { type: 'IMPORT', amountCents: item.balanceCents, validUntil: item.validUntil, at: at.toISOString(), idempotencyKey: 'import' });
          const v = await tx.voucher.create({
            data: { tenantId, codeHash: hash, codeEnc: this.encryptCode(tenantId, code), codeLast4: voucherLast4(code), kind: item.kind, purpose, source: 'IMPORT', recipientName: item.recipientName, createdBy: actorId(ctx) },
          });
          await tx.voucherEntry.create({ data: { tenantId, voucherId: v.id, type: 'IMPORT', amountCents: plan.entry.amountCents, validUntil: dbDate(item.validUntil), idempotencyKey: 'import', reason: b.reason, at, createdBy: actorId(ctx) } });
          created++;
        }
        await this.audit.write(tx, { tenantId, actorUserId: actorId(ctx), action: 'voucher.import', resourceType: 'voucher', resourceId: null, after: { created, existing, errors: errors.length, totalCents: b.items.reduce((s, i) => s + i.balanceCents, 0) }, reason: b.reason, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
        return { created, existing, errors };
      },
      { timeoutMs: 120_000 },
    );
  }

  // ------------------------------------------------------------------ Einlösung über die Bridge (Modul 3.6b)
  /**
   * Einlösung an der Kasse (VOU-005, DEC-064: nur online). Die Zahlungs-ID der Kasse ist der
   * Idempotenzschlüssel: eine Wiederholung nach verlorener Antwort bucht nicht doppelt (Szenario 10).
   * Fehlversuche sperren je Mitarbeiter wie im Backoffice (VOU-014).
   */
  async redeemForBridge(bridge: { tenantId: string; locationId: string; deviceId: string; correlationId: string }, b: { paymentId: string; billId: string; employeeId: string; code: string; amountCents: number }) {
    const { tenantId } = bridge;
    const subject = `${tenantId}:employee:${b.employeeId}`;
    const normalized = normalizeVoucherCode(b.code);
    const plausible = isValidVoucherCode(normalized) || isValidImportedCode(normalized);
    const prior = await this.db.tenant(tenantId, (tx) => tx.voucherEntry.findFirst({ where: { type: 'REDEEM', idempotencyKey: b.paymentId } }));
    // Wiederholung ist kein Fehlversuch und braucht keine erneute Freigabe
    if (!prior) await this.rateLimit.peek('voucher-lookup-fail', subject, VOUCHER_LOOKUP_FAILURES);
    const result = await this.db.tenant(tenantId, async (tx) => {
      const v = plausible ? await tx.voucher.findUnique({ where: { tenantId_codeHash: { tenantId, codeHash: this.codeHash(tenantId, normalized) } } }) : null;
      if (!v) {
        await this.audit.write(tx, { tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, actorEmployeeId: b.employeeId, action: 'voucher.lookup', resourceType: 'voucher', resourceId: null, after: { found: false, last4: voucherLast4(normalized) }, correlationId: bridge.correlationId });
        return null;
      }
      if (prior && prior.voucherId !== v.id) throw new ApiError(409, 'VOUCHER_IDEMPOTENCY_MISMATCH', { paymentId: b.paymentId });
      await tx.$queryRaw`SELECT "id" FROM "vouchers" WHERE "id" = ${v.id}::uuid FOR UPDATE`;
      const today = await this.today(tx);
      const rows = await tx.voucherEntry.findMany({ where: { voucherId: v.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      const at = new Date();
      let plan: PlanResult;
      try {
        plan = planRedeem(rows.map(toEntry), { amountCents: b.amountCents, today, at: at.toISOString(), idempotencyKey: b.paymentId });
      } catch (e) {
        throw mapVoucherError(e);
      }
      if (plan.created) {
        await tx.voucherEntry.create({ data: { tenantId, voucherId: v.id, type: 'REDEEM', amountCents: plan.entry.amountCents, idempotencyKey: b.paymentId, locationId: bridge.locationId, paymentId: b.paymentId, at } });
        await this.audit.write(tx, {
          tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, actorEmployeeId: b.employeeId, action: 'voucher.redeem', resourceType: 'voucher', resourceId: v.id,
          after: { amountCents: b.amountCents, paymentId: b.paymentId, billId: b.billId, last4: v.codeLast4 }, correlationId: bridge.correlationId,
        });
      }
      const all = await tx.voucherEntry.findMany({ where: { voucherId: v.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      return this.redemptionDto(v.id, v.codeLast4, b.paymentId, all);
    });
    if (!result) {
      await this.rateLimit.hit('voucher-lookup-fail', subject, 1_000, VOUCHER_LOOKUP_LOCK_SECONDS);
      throw new ApiError(404, 'VOUCHER_NOT_FOUND');
    }
    return result;
  }

  /**
   * Ausgabe eines an der Kasse verkauften Gutscheins (VOU-001, VOU-002, VOU-005; DEC-064: nur online).
   * Idempotent über den Verkaufsschlüssel: eine Wiederholung nach verlorener Antwort liefert denselben
   * Gutschein und denselben Code zurück (für den Druck), legt aber keinen zweiten an.
   */
  async issueForBridge(bridge: { tenantId: string; locationId: string; deviceId: string; correlationId: string }, b: { saleKey: string; invoiceId: string; lineId: string; employeeId: string; kind: 'FIXED' | 'OPEN'; amountCents: number }) {
    const { tenantId } = bridge;
    if (b.saleKey.slice(0, 73) !== `${b.invoiceId}:${b.lineId}`) throw new ApiError(400, 'VALIDATION_FAILED', { field: 'saleKey' });
    return this.db.tenant(tenantId, async (tx) => {
      const prior = await tx.voucher.findUnique({ where: { tenantId_saleKey: { tenantId, saleKey: b.saleKey } }, include: { entries: true } });
      if (prior) {
        const issue = prior.entries.find((e) => e.type === 'ISSUE');
        if (!issue || issue.amountCents !== b.amountCents || prior.kind !== b.kind || prior.saleInvoiceId !== b.invoiceId) throw new ApiError(409, 'VOUCHER_IDEMPOTENCY_MISMATCH', { saleKey: b.saleKey });
        return { saleKey: b.saleKey, voucherId: prior.id, code: this.security.cipher.decrypt(prior.codeEnc, `voucher:${tenantId}`), codeLast4: prior.codeLast4, amountCents: issue.amountCents, validUntil: isoDate(issue.validUntil)! };
      }
      const today = await this.today(tx);
      const months = await this.setting<number>(tx, 'voucher.validityMonths', 36);
      const purpose = await this.setting<string>(tx, 'voucher.purpose', 'MULTI');
      const validUntil = voucherValidUntil(today, months);
      const at = new Date();
      const plan = planIssue([], { type: 'ISSUE', amountCents: b.amountCents, validUntil, at: at.toISOString(), idempotencyKey: b.saleKey });
      // Kollision des HMAC praktisch ausgeschlossen (31^15); trotzdem kein stilles Überschreiben
      let code = '';
      for (let i = 0; i < 5 && !code; i++) {
        const candidate = generateVoucherCode();
        const taken = await tx.voucher.findUnique({ where: { tenantId_codeHash: { tenantId, codeHash: this.codeHash(tenantId, candidate) } }, select: { id: true } });
        if (!taken) code = candidate;
      }
      if (!code) throw new ApiError(503, 'VOUCHER_CODE_UNAVAILABLE');
      const v = await tx.voucher.create({
        data: { tenantId, locationId: bridge.locationId, codeHash: this.codeHash(tenantId, code), codeEnc: this.encryptCode(tenantId, code), codeLast4: voucherLast4(code), kind: b.kind, purpose, source: 'POS', saleInvoiceId: b.invoiceId, saleLineId: b.lineId, saleKey: b.saleKey },
      });
      await tx.voucherEntry.create({ data: { tenantId, voucherId: v.id, type: 'ISSUE', amountCents: plan.entry.amountCents, validUntil: dbDate(validUntil), idempotencyKey: b.saleKey, locationId: bridge.locationId, invoiceId: b.invoiceId, at } });
      await this.audit.write(tx, {
        tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, actorEmployeeId: b.employeeId, action: 'voucher.issue', resourceType: 'voucher', resourceId: v.id,
        after: { amountCents: b.amountCents, kind: b.kind, validUntil, invoiceId: b.invoiceId, last4: v.codeLast4 }, correlationId: bridge.correlationId,
      });
      return { saleKey: b.saleKey, voucherId: v.id, code, codeLast4: v.codeLast4, amountCents: b.amountCents, validUntil };
    });
  }

  async redemptionForBridge(bridge: { tenantId: string }, paymentId: string) {
    return this.db.tenant(bridge.tenantId, async (tx) => {
      const e = await tx.voucherEntry.findFirst({ where: { type: 'REDEEM', idempotencyKey: paymentId }, include: { voucher: { select: { codeLast4: true } } } });
      if (!e) throw new ApiError(404, 'VOUCHER_REDEMPTION_NOT_FOUND');
      const all = await tx.voucherEntry.findMany({ where: { voucherId: e.voucherId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      return this.redemptionDto(e.voucherId, e.voucher.codeLast4, paymentId, all);
    });
  }

  /** Rückbuchung einer an der Kasse stornierten Gutscheinzahlung (VOU-017); idempotent */
  async reverseForBridge(bridge: { tenantId: string; locationId: string; deviceId: string; correlationId: string }, paymentId: string) {
    return this.db.tenant(bridge.tenantId, async (tx) => {
      const e = await tx.voucherEntry.findFirst({ where: { type: 'REDEEM', idempotencyKey: paymentId }, include: { voucher: { select: { codeLast4: true } } } });
      if (!e) throw new ApiError(404, 'VOUCHER_REDEMPTION_NOT_FOUND');
      await tx.$queryRaw`SELECT "id" FROM "vouchers" WHERE "id" = ${e.voucherId}::uuid FOR UPDATE`;
      const rows = await tx.voucherEntry.findMany({ where: { voucherId: e.voucherId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      const at = new Date();
      let plan: PlanResult;
      try {
        plan = planReverseRedeem(rows.map(toEntry), { redemptionKey: paymentId, at: at.toISOString(), idempotencyKey: `reverse:${paymentId}` });
      } catch (err) {
        throw mapVoucherError(err);
      }
      if (plan.created) {
        await tx.voucherEntry.create({ data: { tenantId: bridge.tenantId, voucherId: e.voucherId, type: 'REVERSE_REDEEM', amountCents: plan.entry.amountCents, idempotencyKey: plan.entry.idempotencyKey, reverses: paymentId, locationId: bridge.locationId, paymentId, at, reason: 'payment.voided' } });
        await this.audit.write(tx, { tenantId: bridge.tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, actorUserId: null, action: 'voucher.redeem.reversed', resourceType: 'voucher', resourceId: e.voucherId, after: { amountCents: plan.entry.amountCents, paymentId }, correlationId: bridge.correlationId });
      }
      const all = await tx.voucherEntry.findMany({ where: { voucherId: e.voucherId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      return this.redemptionDto(e.voucherId, e.voucher.codeLast4, paymentId, all);
    });
  }

  private redemptionDto(voucherId: string, codeLast4: string, paymentId: string, entries: EntryRow[]) {
    const redeem = entries.find((e) => e.type === 'REDEEM' && e.idempotencyKey === paymentId)!;
    const balance = entries.reduce((sum, e) => sum + e.amountCents, 0);
    return { paymentId, voucherId, codeLast4, amountCents: -redeem.amountCents, balanceAfterCents: balance, reversed: entries.some((e) => e.type === 'REVERSE_REDEEM' && e.reverses === paymentId) };
  }

  // ------------------------------------------------------------------ intern
  /** Eine Buchung mit Sperre auf dem Gutschein; Wiederholung mit gleichem Schlüssel bucht nicht erneut */
  private async book(ctx: RequestContext, tenantId: string, id: string, action: string, reason: string, plan: (entries: VoucherEntry[], today: string, at: string, tx: Tx) => PlanResult | Promise<PlanResult>) {
    return this.db.tenant(tenantId, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "vouchers" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound();
      const today = await this.today(tx);
      const rows = await tx.voucherEntry.findMany({ where: { voucherId: id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      const before = voucherView(rows.map(toEntry), today);
      const at = new Date();
      let result: PlanResult;
      try {
        result = await plan(rows.map(toEntry), today, at.toISOString(), tx);
      } catch (e) {
        throw mapVoucherError(e);
      }
      if (result.created) {
        const e = result.entry;
        await tx.voucherEntry.create({
          data: { tenantId, voucherId: id, type: e.type, amountCents: e.amountCents, validUntil: e.validUntil ? dbDate(e.validUntil) : null, idempotencyKey: e.idempotencyKey, reverses: e.reverses ?? null, reason, at, createdBy: actorId(ctx), locationId: ctx.locationId ?? null },
        });
        const after = voucherView([...rows.map(toEntry), e], today);
        await this.audit.write(tx, {
          tenantId, locationId: ctx.locationId ?? null, actorUserId: actorId(ctx), action, resourceType: 'voucher', resourceId: id,
          before: { status: before.status, balanceCents: before.balanceCents, validUntil: before.validUntil }, after: { status: after.status, balanceCents: after.balanceCents, validUntil: after.validUntil, amountCents: e.amountCents },
          reason, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
        });
      }
      const v = await tx.voucher.findUniqueOrThrow({ where: { id }, include: { entries: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } });
      return this.detailDto(v, v.entries, today);
    });
  }

  /** Geschäftstag des Mandanten (erster Standort; Gutscheine gelten mandantenweit) */
  private async today(tx: Tx): Promise<string> {
    const loc = await tx.location.findFirst({ orderBy: { createdAt: 'asc' }, select: { timezone: true, businessDayCutoff: true } });
    return businessDate(new Date(), loc?.timezone ?? 'Europe/Luxembourg', loc?.businessDayCutoff ?? '05:00');
  }

  private async setting<T>(tx: Tx, key: string, fallback: T): Promise<T> {
    const row = await tx.setting.findFirst({ where: { key, locationId: null, validFrom: { lte: new Date() } }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
    return row ? (row.value as T) : fallback;
  }

  private dto(v: VoucherRow, entries: EntryRow[], today: string) {
    const view = voucherView(entries.map(toEntry), today);
    return {
      id: v.id, codeLast4: v.codeLast4, kind: v.kind as 'FIXED' | 'OPEN', purpose: v.purpose as 'SINGLE' | 'MULTI', source: v.source as 'POS' | 'ONLINE' | 'IMPORT',
      status: view.status, balanceCents: view.balanceCents, initialCents: view.initialCents, redeemedCents: view.redeemedCents, validUntil: view.validUntil,
      locationId: v.locationId, saleInvoiceId: v.saleInvoiceId, recipientName: v.recipientName, createdAt: v.createdAt.toISOString(),
    };
  }

  private detailDto(v: VoucherRow, entries: EntryRow[], today: string) {
    return {
      ...this.dto(v, entries, today), buyerName: v.buyerName, buyerEmail: v.buyerEmail, recipientEmail: v.recipientEmail, message: v.message,
      entries: entries.map((e) => ({ id: e.id, type: e.type as VoucherEntry['type'], amountCents: e.amountCents, validUntil: isoDate(e.validUntil), at: e.at.toISOString(), reason: e.reason, locationId: e.locationId, invoiceId: e.invoiceId, paymentId: e.paymentId })),
    };
  }
}

/** Fachfehler des Ledgers → API-Fehler 409 mit stabilem Code; Datenbank-Schutz → 409 VOUCHER_INSUFFICIENT */
export function mapVoucherError(e: unknown): unknown {
  if (e instanceof VoucherError) return new ApiError(409, e.code, e.details);
  return e;
}
