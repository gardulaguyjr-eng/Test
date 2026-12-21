import { canonicalJson } from '../billing/canonical.js';
import { creditableCents, creditNoteLines, invoiceLinesFromPart, invoiceTotals, saleContextOf, type InvoicePayment, type InvoiceSnapshot, type InvoiceType, INVOICE_SCHEMA_VERSION } from '../billing/invoice.js';
import { sha256Hex } from '../billing/sha256.js';
import { isZero } from '../billing/fraction.js';
import { billableLines, billAmount, billingProgress, billItems, billRemaining, billSeat, equalSplitAmounts, partGrossCents, remainingCents, remainingFraction, type BillableLine, type BillPart } from '../billing/split.js';
import { assertMovement, assertWithdrawal, cashTotals, closeCash, countCash, type CashMovement } from '../finance/cash.js';
import { assertPaymentAmount, cashTender, coverage, isInFlight, isSettled, OFFLINE_METHODS } from '../finance/payment.js';
import type { Command, CommandEnvelope } from '../order/commands.js';
import { authorize, reject, requirePermission, type ApplyContext } from '../order/errors.js';
import { orderTotals } from '../order/machine.js';
import type { AuditHint, DomainEvent, LocationState, Order } from '../order/types.js';
import type { Bill, CashSessionState, FinanceStamp, Payment, ProvisionalReceipt, RegisterCommand, RegisterState } from './types.js';

/**
 * Kassenbefehle der Bridge (Modul 3.3): Teilbeleg öffnen, bezahlen, Beleg ausstellen, Gutschrift, Duplikat,
 * Tisch schließen, Kassensitzung. Reine Funktion wie der Bestellautomat; alle äußeren Fakten kommen über
 * `env.stamp` (DEC-064), damit das Nachspielen in der Cloud dasselbe Ergebnis liefert.
 */

export function emptyRegister(): RegisterState {
  return { bills: {}, invoices: {}, sequences: {}, cashSessions: {}, openSessionByRegister: {}, provisionalCount: {} };
}

const REGISTER_TYPES: ReadonlySet<string> = new Set<RegisterCommand['type']>([
  'bill.open', 'bill.cancel', 'bill.provisional', 'bill.issue', 'payment.add', 'payment.void', 'order.close',
  'invoice.credit', 'invoice.duplicate', 'cash.open', 'cash.movement', 'cash.close',
]);
export const isRegisterCommand = (c: Command): c is RegisterCommand => REGISTER_TYPES.has(c.type);

export interface RegisterHelpers {
  order(id: string): Order;
  touch(o: Order): void;
  releaseTables(o: Order): void;
  audit(a: Omit<AuditHint, 'approvedBy'>, approvedBy?: string | null): void;
}

/** Belegnummer: Präfix + sechsstellige laufende Nummer (INV-004, INV-005) */
export const formatInvoiceNumber = (prefix: string, no: number) => `${prefix}${String(no).padStart(6, '0')}`;

/** Prüfwert eines Belegs: SHA-256 der kanonischen Darstellung, die den Prüfwert des Vorgängers enthält (INV-009) */
export const invoiceHash = (snapshot: InvoiceSnapshot) => sha256Hex(canonicalJson(snapshot));

const MAX_TEXT = 200;
const reasonRequired = (r: string | null | undefined) => {
  if (!r?.trim()) reject('VALIDATION', { field: 'reason' });
  if (r!.length > MAX_TEXT) reject('VALIDATION', { field: 'reason' });
};

/** Offener Betrag eines Teilbelegs und Restbetrag für eine weitere Zahlung */
export function billCoverage(b: Bill) {
  const total = partGrossCents(b.part);
  const cov = coverage(total, b.payments);
  return { ...cov, payableCents: Math.max(0, total - cov.paidCents - cov.inFlightCents) };
}

/** Abrechnungsstand einer Bestellung aus ihren Teilbelegen (offene Entwürfe reservieren ihren Anteil) */
export function orderBillingState(state: LocationState, orderId: string, onlyIssued = false) {
  const o = state.orders[orderId];
  const bills = Object.values(state.register?.bills ?? {}).filter((b) => b.orderId === orderId && (onlyIssued ? b.status === 'ISSUED' : b.status !== 'CANCELLED'));
  const lines = o ? billableLines(o) : [];
  const progress = billingProgress(bills.map((b) => b.part));
  return { lines, bills, progress, openCents: remainingCents(lines, progress), fullyBilled: isFullyBilled(lines, progress) };
}

function isFullyBilled(lines: readonly BillableLine[], progress: ReturnType<typeof billingProgress>): boolean {
  if (progress.amountMode) return remainingCents(lines, progress) === 0;
  return lines.every((l) => isZero(remainingFraction(l, progress)));
}

export function handleRegister(s: LocationState, env: CommandEnvelope, ctx: ApplyContext, events: DomainEvent[], h: RegisterHelpers): void {
  const c = env.command as RegisterCommand;
  const at = env.issuedAt;
  const reg = (s.register ??= emptyRegister());
  const stamp = (): FinanceStamp => env.stamp ?? reject('STAMP_MISSING');
  const bill = (id: string): Bill => reg.bills[id] ?? reject('BILL_NOT_FOUND', { billId: id });
  const openBill = (id: string): Bill => {
    const b = bill(id);
    if (b.status !== 'OPEN') reject('BILL_NOT_OPEN', { billId: id, status: b.status });
    return b;
  };
  const billChanged = (b: Bill) => events.push({ type: 'bill.changed', billId: b.billId, orderId: b.orderId, status: b.status });
  const findPayment = (id: string): { b: Bill; p: Payment } | null => {
    for (const b of Object.values(reg.bills)) {
      const p = b.payments.find((x) => x.paymentId === id);
      if (p) return { b, p };
    }
    return null;
  };
  /** offene Sitzung der Kasse dieses Geräts; im Schulungsmodus keine (INV-017) */
  const sessionFor = (st: FinanceStamp): CashSessionState | null => {
    if (st.training) return null;
    if (!st.registerId) return reject('CASH_SESSION_REQUIRED');
    const id = reg.openSessionByRegister[st.registerId];
    return id ? reg.cashSessions[id]! : reject('CASH_SESSION_REQUIRED', { registerId: st.registerId });
  };
  const book = (session: CashSessionState, m: CashMovement) => {
    if (session.movements.some((x) => x.movementId === m.movementId)) reject('VALIDATION', { field: 'movementId' });
    assertMovement(m);
    session.movements.push(m);
    events.push({ type: 'cash.changed', cashSessionId: session.cashSessionId, totals: cashTotals(session.openingFloatCents, session.movements), status: session.status });
  };
  const kick = (registerId: string | null) => {
    if (registerId) events.push({ type: 'drawer.kick', registerId });
  };
  /** Original aus der Belegablage der Bridge, gegen den Prüfwert im Index geprüft */
  const original = (st: FinanceStamp, invoiceId: string): InvoiceSnapshot => {
    const o = st.original ?? reject('STAMP_MISSING', { field: 'original' });
    if (o.invoiceId !== invoiceId) reject('INVOICE_MISMATCH', { invoiceId });
    const entry = reg.invoices[invoiceId];
    if (entry && invoiceHash(o) !== entry.hash) reject('INVOICE_MISMATCH', { invoiceId });
    return o;
  };
  /** Nummer vergeben, Prüfwert berechnen und Beleg in den Index aufnehmen */
  const issue = (draft: Omit<InvoiceSnapshot, 'number' | 'sequenceId' | 'sequenceNo' | 'previousHash'>, st: FinanceStamp): { snapshot: InvoiceSnapshot; hash: string } => {
    if (reg.invoices[draft.invoiceId]) reject('INVOICE_EXISTS', { invoiceId: draft.invoiceId });
    let snapshot: InvoiceSnapshot;
    if (st.training) {
      snapshot = { ...draft, number: null, sequenceId: null, sequenceNo: null, previousHash: null };
    } else {
      const ref = st.sequences[draft.type] ?? reject('STAMP_MISSING', { field: 'sequence', type: draft.type });
      const seq = (reg.sequences[ref.sequenceId] ??= { next: 1, lastHash: null });
      snapshot = { ...draft, number: formatInvoiceNumber(ref.prefix, seq.next), sequenceId: ref.sequenceId, sequenceNo: seq.next, previousHash: seq.lastHash };
    }
    const hash = invoiceHash(snapshot);
    if (snapshot.sequenceId) {
      const seq = reg.sequences[snapshot.sequenceId]!;
      seq.next += 1;
      seq.lastHash = hash;
    }
    reg.invoices[snapshot.invoiceId] = {
      invoiceId: snapshot.invoiceId, type: snapshot.type, number: snapshot.number, hash, orderId: snapshot.order?.orderId ?? null,
      totalGrossCents: snapshot.totalGrossCents, credits: [], duplicates: 0, businessDate: snapshot.businessDate, training: snapshot.training,
    };
    events.push({ type: 'invoice.issued', invoice: snapshot, hash });
    events.push({ type: 'receipt.print', kind: 'INVOICE', registerId: st.registerId, invoiceId: snapshot.invoiceId, orderId: snapshot.order?.orderId ?? null });
    return { snapshot, hash };
  };

  switch (c.type) {
    case 'bill.open': {
      requirePermission(ctx, 'invoice.issue');
      const o = h.order(c.orderId);
      if (reg.bills[c.billId]) reject('BILL_EXISTS', { billId: c.billId });
      const { lines, progress, openCents } = orderBillingState(s, o.orderId);
      let part: BillPart;
      let splitPart: Bill['splitPart'] = null;
      const sp = c.split;
      switch (sp.kind) {
        case 'ALL': part = billRemaining(lines, progress); break;
        case 'ITEMS': part = billItems(lines, progress, sp.lines); break;
        case 'SEAT': part = billSeat(lines, progress, sp.seat); break;
        case 'AMOUNT': part = billAmount(lines, progress, sp.amountCents); break;
        case 'EQUAL': {
          // gleichmäßig: Teil i von n aus dem dann offenen Rest; Unterschied höchstens 1 Cent (INV-003)
          if (!Number.isInteger(sp.of) || !Number.isInteger(sp.index) || sp.index < 1 || sp.index > sp.of) reject('VALIDATION', { field: 'split' });
          const rest = sp.of - sp.index + 1;
          const amount = rest === 1 ? openCents : equalSplitAmounts(openCents, rest)[0]!;
          part = billAmount(lines, progress, amount);
          splitPart = { index: sp.index, of: sp.of };
          break;
        }
      }
      const b: Bill = { billId: c.billId, orderId: o.orderId, status: 'OPEN', part, splitPart, payments: [], invoiceId: null, openedBy: env.actorId, openedAt: at };
      reg.bills[b.billId] = b;
      billChanged(b);
      h.touch(o);
      return;
    }
    case 'bill.cancel': {
      requirePermission(ctx, 'invoice.issue');
      const b = openBill(c.billId);
      reasonRequired(c.reason);
      // Zahlungen zuerst stornieren; ein Entwurf mit Geld bleibt bestehen (PAY-009)
      if (b.payments.some((p) => isSettled(p.status) || isInFlight(p.status))) reject('BILL_HAS_PAYMENTS', { billId: b.billId });
      b.status = 'CANCELLED';
      h.audit({ action: 'bill.cancelled', resourceType: 'bill', resourceId: b.billId, before: { status: 'OPEN' }, after: { status: 'CANCELLED' }, reason: c.reason });
      billChanged(b);
      const o = s.orders[b.orderId];
      if (o) h.touch(o);
      return;
    }
    case 'bill.provisional': {
      requirePermission(ctx, 'invoice.issue');
      const o = h.order(c.orderId);
      const count = (reg.provisionalCount[o.orderId] ?? 0) + 1;
      reg.provisionalCount[o.orderId] = count;
      const issued = orderBillingState(s, o.orderId, true);
      const totals = orderTotals(o);
      const provisional: ProvisionalReceipt = {
        orderId: o.orderId, orderNumber: o.number, tableIds: [...o.tableIds], count, totalCents: totals.totalCents, openCents: issued.openCents,
        lines: issued.lines.map((l) => ({ name: l.name, quantity: l.quantity, grossCents: l.grossCents })), at,
      };
      events.push({ type: 'receipt.print', kind: 'PROVISIONAL', registerId: env.stamp?.registerId ?? null, invoiceId: null, orderId: o.orderId, provisional });
      // jede Zwischenrechnung wird protokolliert (Nachweis gegen Missbrauch, PRT-013)
      h.audit({ action: 'invoice.provisional', resourceType: 'order', resourceId: o.orderId, before: null, after: { count, totalCents: totals.totalCents }, reason: null });
      return;
    }
    case 'payment.add': {
      requirePermission(ctx, 'payment.create');
      const b = openBill(c.billId);
      if (findPayment(c.paymentId)) reject('PAYMENT_EXISTS', { paymentId: c.paymentId });
      if (!OFFLINE_METHODS.includes(c.method)) reject('PAYMENT_NOT_ALLOWED', { method: c.method });
      const st = stamp();
      const { payableCents } = billCoverage(b);
      if (payableCents === 0) reject('VALIDATION', { field: 'amountCents', message: 'nothing open' });
      let amount: number;
      let tip: number;
      let change = 0;
      let session: CashSessionState | null = null;
      if (c.method === 'CASH') {
        if (c.givenCents === null) reject('VALIDATION', { field: 'givenCents' });
        const tender = cashTender(payableCents, c.givenCents!, c.tipCents);
        amount = tender.amountCents;
        tip = tender.tipCents;
        change = tender.changeCents;
        session = sessionFor(st);
      } else {
        assertPaymentAmount(payableCents, c.amountCents, c.tipCents);
        amount = c.amountCents;
        tip = c.tipCents;
      }
      if (c.reference !== null && c.reference.length > 100) reject('VALIDATION', { field: 'reference' });
      const p: Payment = {
        paymentId: c.paymentId, billId: b.billId, method: c.method, status: 'SUCCEEDED', amountCents: amount, tipCents: tip, refundedCents: 0,
        givenCents: c.method === 'CASH' ? c.givenCents : null, changeCents: change, reference: c.reference, cashSessionId: session?.cashSessionId ?? null, at, by: env.actorId,
      };
      b.payments.push(p);
      if (c.method === 'CASH') {
        // Barverkauf automatisch in die offene Sitzung (CASH-004); Schublade öffnet sich (PRT-014)
        if (session) book(session, { movementId: `pay:${p.paymentId}`, type: 'SALE', amountCents: amount + tip, reason: null, employeeId: env.actorId, at });
        kick(st.registerId);
      } else {
        // manuell bestätigte Zahlung (Notfallterminal, extern) wird protokolliert (PAY-006)
        h.audit({ action: 'payment.manual', resourceType: 'payment', resourceId: p.paymentId, before: null, after: { method: p.method, amountCents: amount, tipCents: tip, reference: p.reference }, reason: null });
      }
      billChanged(b);
      return;
    }
    case 'payment.void': {
      const found = findPayment(c.paymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: c.paymentId });
      const { b, p } = found;
      if (b.status !== 'OPEN') reject('BILL_NOT_OPEN', { billId: b.billId, status: b.status }); // nach Ausstellung nur per Gutschrift (INV-013)
      if (p.status !== 'SUCCEEDED') reject('PAYMENT_NOT_ALLOWED', { status: p.status });
      reasonRequired(c.reason);
      const total = p.amountCents + p.tipCents;
      const approvedBy = authorize(ctx, env, 'payment.refund', (cons) => cons.maxAmountCents === undefined || total <= cons.maxAmountCents);
      if (p.method === 'CASH') {
        const st = stamp();
        const session = sessionFor(st);
        if (session) {
          assertWithdrawal(cashTotals(session.openingFloatCents, session.movements), total);
          book(session, { movementId: `void:${p.paymentId}`, type: 'REFUND', amountCents: total, reason: c.reason, employeeId: env.actorId, at });
        }
        kick(st.registerId);
      }
      // Rücknahme vor Ausstellung des Belegs: die Zahlung zählt nicht mehr (kein Statusübergang des Anbieters)
      p.status = 'CANCELLED';
      h.audit({ action: 'payment.voided', resourceType: 'payment', resourceId: p.paymentId, before: { status: 'SUCCEEDED', amountCents: p.amountCents, tipCents: p.tipCents }, after: { status: 'CANCELLED' }, reason: c.reason }, approvedBy);
      billChanged(b);
      return;
    }
    case 'bill.issue': {
      requirePermission(ctx, 'invoice.issue');
      const st = stamp();
      const b = openBill(c.billId);
      const o = h.order(b.orderId);
      const cov = billCoverage(b);
      // erst bei vollständiger Deckung (INV-020); offene Posten folgen mit Modul 3.8
      if (!cov.covered) reject('BILL_NOT_COVERED', { billId: b.billId, totalCents: cov.totalCents, paidCents: cov.paidCents, inFlightCents: cov.inFlightCents });
      const lines = billableLines(o);
      const rate = (id: string) => st.rates[id] ?? reject('STAMP_MISSING', { field: 'rates', taxClassId: id });
      const invLines = invoiceLinesFromPart(lines, b.part, rate);
      const totals = invoiceTotals(invLines, st.taxRounding);
      const settled = b.payments.filter((p) => isSettled(p.status));
      const payments: InvoicePayment[] = settled.map((p) => ({ paymentId: p.paymentId, method: p.method, amountCents: p.amountCents, tipCents: p.tipCents, reference: p.reference }));
      const type: InvoiceType = c.customer ? 'INVOICE' : 'RECEIPT';
      const { snapshot } = issue({
        schemaVersion: INVOICE_SCHEMA_VERSION, invoiceId: c.invoiceId, type, training: st.training, tenantId: st.tenantId, locationId: s.locationId,
        businessDate: st.businessDate, issuedAt: at, issuedBy: env.actorId, deviceId: env.deviceId, locale: st.locale,
        order: { orderId: o.orderId, number: o.number, serviceType: o.serviceType, tableIds: [...o.tableIds], guestCount: o.guestCount },
        saleContext: saleContextOf(o.serviceType), splitMode: b.part.mode, splitPart: b.splitPart, corrects: null, issuer: st.issuer, customer: c.customer,
        lines: invLines, taxRounding: st.taxRounding, ...totals, payments, tipCents: settled.reduce((sum, p) => sum + p.tipCents, 0),
      }, st);
      b.status = 'ISSUED';
      b.invoiceId = snapshot.invoiceId;
      billChanged(b);
      h.touch(o);
      return;
    }
    case 'order.close': {
      requirePermission(ctx, 'order.edit');
      const o = h.order(c.orderId);
      const { lines, bills, progress, fullyBilled } = orderBillingState(s, o.orderId);
      const open = bills.filter((b) => b.status === 'OPEN');
      // Tisch schließen erst nach vollständiger Abrechnung (POS-024, INV-020)
      if (open.length) reject('ORDER_NOT_SETTLED', { openBills: open.map((b) => b.billId) });
      if (lines.length > 0 && !fullyBilled) reject('ORDER_NOT_SETTLED', { openCents: remainingCents(lines, progress) });
      o.status = 'CLOSED';
      const tableIds = [...o.tableIds];
      h.releaseTables(o);
      if (env.stamp?.tableAfterClose === 'FREE') {
        for (const id of tableIds) {
          const t = s.tables[id];
          if (t && t.orderIds.length === 0 && t.status !== 'FREE') {
            t.status = 'FREE';
            events.push({ type: 'table.changed', tableId: id, status: 'FREE' });
          }
        }
      }
      h.touch(o);
      return;
    }
    case 'invoice.credit': {
      const st = stamp();
      const orig = original(st, c.originalInvoiceId);
      if (orig.training !== st.training) reject('INVOICE_MISMATCH', { field: 'training' });
      reasonRequired(c.reason);
      const prev = st.previousCredits ?? [];
      const entry = reg.invoices[orig.invoiceId];
      if (entry) {
        const ids = new Set(prev.map((x) => x.invoiceId));
        if (ids.size !== entry.credits.length || entry.credits.some((id) => !ids.has(id))) reject('INVOICE_MISMATCH', { field: 'previousCredits' });
        for (const pc of prev) if (reg.invoices[pc.invoiceId] && invoiceHash(pc) !== reg.invoices[pc.invoiceId]!.hash) reject('INVOICE_MISMATCH', { invoiceId: pc.invoiceId });
      }
      if (prev.some((x) => x.corrects?.invoiceId !== orig.invoiceId)) reject('INVOICE_MISMATCH', { field: 'previousCredits' });
      if (creditableCents(orig, prev) <= 0) reject('VALIDATION', { field: 'selection', message: 'already fully credited' });
      const approvedBy = authorize(ctx, env, 'invoice.correct');
      const { lines, splitMode } = creditNoteLines(orig, prev, c.selection);
      const totals = invoiceTotals(lines, orig.taxRounding);
      const refundCents = -totals.totalGrossCents;
      const payments: InvoicePayment[] = [];
      let refundApprovedBy: string | null = null;
      if (c.refund) {
        // Rückerstattung immer mit Gutschrift (INV-013, PAY-011); Karte über den Anbieter (Modul 3.5)
        if (findPayment(c.refund.paymentId)) reject('PAYMENT_EXISTS', { paymentId: c.refund.paymentId });
        refundApprovedBy = authorize(ctx, env, 'payment.refund', (cons) => cons.maxAmountCents === undefined || refundCents <= cons.maxAmountCents);
        if (c.refund.method === 'CASH') {
          const session = sessionFor(st);
          if (session) {
            assertWithdrawal(cashTotals(session.openingFloatCents, session.movements), refundCents);
            book(session, { movementId: `refund:${c.refund.paymentId}`, type: 'REFUND', amountCents: refundCents, reason: c.reason, employeeId: env.actorId, at });
          }
          kick(st.registerId);
        }
        payments.push({ paymentId: c.refund.paymentId, method: c.refund.method, amountCents: -refundCents, tipCents: 0, reference: null });
      }
      const { snapshot } = issue({
        schemaVersion: INVOICE_SCHEMA_VERSION, invoiceId: c.invoiceId, type: 'CREDIT_NOTE', training: st.training, tenantId: st.tenantId, locationId: s.locationId,
        // Korrektur im aktuellen Geschäftstag; abgeschlossene Tage bleiben unverändert (INV-012)
        businessDate: st.businessDate, issuedAt: at, issuedBy: env.actorId, deviceId: env.deviceId, locale: st.locale, order: orig.order,
        saleContext: orig.saleContext, splitMode, splitPart: null, corrects: { invoiceId: orig.invoiceId, number: orig.number }, issuer: st.issuer,
        customer: orig.customer, lines, taxRounding: orig.taxRounding, ...totals, payments, tipCents: 0,
      }, st);
      if (entry) entry.credits.push(snapshot.invoiceId);
      h.audit({ action: 'invoice.credited', resourceType: 'invoice', resourceId: orig.invoiceId, before: { number: orig.number, creditableCents: creditableCents(orig, prev) }, after: { creditNoteId: snapshot.invoiceId, number: snapshot.number, totalGrossCents: snapshot.totalGrossCents, refund: c.refund?.method ?? null }, reason: c.reason }, approvedBy ?? refundApprovedBy);
      return;
    }
    case 'invoice.duplicate': {
      requirePermission(ctx, 'invoice.reprint');
      const st = stamp();
      const orig = original(st, c.invoiceId);
      const entry = reg.invoices[orig.invoiceId];
      const copyNo = entry ? ++entry.duplicates : undefined;
      events.push({ type: 'receipt.print', kind: 'DUPLICATE', registerId: st.registerId, invoiceId: orig.invoiceId, orderId: orig.order?.orderId ?? null, ...(copyNo ? { copyNo } : {}) });
      h.audit({ action: 'invoice.reprinted', resourceType: 'invoice', resourceId: orig.invoiceId, before: null, after: { number: orig.number, copyNo: copyNo ?? null }, reason: null });
      return;
    }
    case 'cash.open': {
      requirePermission(ctx, 'cash.session.open');
      const st = stamp();
      if (st.training) reject('VALIDATION', { field: 'training' });
      if (!st.registerId) return reject('VALIDATION', { field: 'registerId' });
      if (reg.openSessionByRegister[st.registerId]) reject('CASH_SESSION_OPEN', { registerId: st.registerId });
      if (reg.cashSessions[c.cashSessionId]) reject('VALIDATION', { field: 'cashSessionId' });
      if (!Number.isSafeInteger(c.openingFloatCents) || c.openingFloatCents < 0) reject('VALIDATION', { field: 'openingFloatCents' });
      const session: CashSessionState = {
        cashSessionId: c.cashSessionId, registerId: st.registerId, status: 'OPEN', openingFloatCents: c.openingFloatCents, openedBy: env.actorId, openedAt: at,
        businessDate: st.businessDate, movements: [], closedBy: null, closedAt: null, closing: null,
      };
      reg.cashSessions[session.cashSessionId] = session;
      reg.openSessionByRegister[st.registerId] = session.cashSessionId;
      h.audit({ action: 'cash.session.opened', resourceType: 'cash_session', resourceId: session.cashSessionId, before: null, after: { registerId: st.registerId, openingFloatCents: c.openingFloatCents }, reason: null });
      events.push({ type: 'cash.changed', cashSessionId: session.cashSessionId, totals: cashTotals(session.openingFloatCents, []), status: 'OPEN' });
      kick(st.registerId);
      return;
    }
    case 'cash.movement': {
      const st = stamp();
      const approvedBy = c.movementType === 'DRAWER_OPEN_NO_SALE' ? authorize(ctx, env, 'cash.drawer.open') : authorize(ctx, env, 'cash.movement.create');
      const session = sessionFor(st) ?? reject('VALIDATION', { field: 'training' });
      const m: CashMovement = { movementId: c.movementId, type: c.movementType, amountCents: c.amountCents, reason: c.reason, employeeId: env.actorId, at };
      assertMovement(m);
      if (c.movementType === 'PAY_OUT' || c.movementType === 'SAFE_DROP' || c.movementType === 'TIP_OUT') {
        assertWithdrawal(cashTotals(session.openingFloatCents, session.movements), c.amountCents);
      }
      book(session, m);
      h.audit({ action: 'cash.movement', resourceType: 'cash_movement', resourceId: m.movementId, before: null, after: { cashSessionId: session.cashSessionId, type: m.type, amountCents: m.amountCents }, reason: m.reason }, approvedBy);
      if (c.movementType !== 'CORRECTION') kick(session.registerId);
      return;
    }
    case 'cash.close': {
      requirePermission(ctx, 'cash.session.close');
      const st = stamp();
      const session = reg.cashSessions[c.cashSessionId] ?? reject('CASH_SESSION_NOT_FOUND', { cashSessionId: c.cashSessionId });
      if (session.status !== 'OPEN') reject('CASH_SESSION_NOT_FOUND', { cashSessionId: c.cashSessionId, status: session.status });
      const totals = cashTotals(session.openingFloatCents, session.movements);
      const closing = closeCash(totals, countCash(c.counts));
      // Differenz nur mit Begründung (CASH-007); Korrektur später nur als neue Buchung (CASH-009)
      if (closing.differenceCents !== 0) reasonRequired(c.reason);
      session.status = 'CLOSED';
      session.closedBy = env.actorId;
      session.closedAt = at;
      session.closing = closing;
      delete reg.openSessionByRegister[session.registerId];
      h.audit({ action: 'cash.session.closed', resourceType: 'cash_session', resourceId: session.cashSessionId, before: { expectedCents: totals.expectedCents }, after: { countedCents: closing.countedCents, differenceCents: closing.differenceCents, counts: c.counts }, reason: c.reason });
      events.push({ type: 'cash.changed', cashSessionId: session.cashSessionId, totals, status: 'CLOSED' });
      events.push({ type: 'receipt.print', kind: 'CASH_CLOSING', registerId: st.registerId ?? session.registerId, invoiceId: null, orderId: null, cashSessionId: session.cashSessionId });
      return;
    }
  }
}
