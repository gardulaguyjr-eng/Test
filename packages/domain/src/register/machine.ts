import { canonicalJson } from '../billing/canonical.js';
import { allocateProportionally } from '../rounding.js';
import { creditableCents, creditNoteLines, invoiceLinesFromPart, invoiceTotals, saleContextOf, type InvoicePayment, type InvoiceSnapshot, type InvoiceType, INVOICE_SCHEMA_VERSION } from '../billing/invoice.js';
import { sha256Hex } from '../billing/sha256.js';
import { DEFAULT_INVOICE_RULES, missingPartyFields } from '../billing/party-fields.js';
import { isZero } from '../billing/fraction.js';
import { billableLines, billAmount, billingProgress, billItems, billRemaining, billSeat, equalSplitAmounts, partGrossCents, remainingCents, remainingFraction, type BillableLine, type BillPart } from '../billing/split.js';
import { assertMovement, assertWithdrawal, cashTotals, closeCash, countCash, type CashMovement } from '../finance/cash.js';
import { assertPaymentAmount, cashTender, coverage, isInFlight, isSettled, OFFLINE_METHODS, refundableCents, statusAfterRefund, transitionPayment } from '../finance/payment.js';
import type { Command, CommandEnvelope } from '../order/commands.js';
import { authorize, reject, requirePermission, type ApplyContext } from '../order/errors.js';
import { orderTotals } from '../order/machine.js';
import type { AuditHint, DomainEvent, LocationState, Order } from '../order/types.js';
import type { Bill, CardRefund, CashSessionState, FinanceStamp, Payment, ProvisionalReceipt, RegisterCommand, RegisterState, VoucherSale } from './types.js';

/**
 * Kassenbefehle der Bridge (Modul 3.3): Teilbeleg öffnen, bezahlen, Beleg ausstellen, Gutschrift, Duplikat,
 * Tisch schließen, Kassensitzung. Reine Funktion wie der Bestellautomat; alle äußeren Fakten kommen über
 * `env.stamp` (DEC-064), damit das Nachspielen in der Cloud dasselbe Ergebnis liefert.
 */

export function emptyRegister(): RegisterState {
  return { bills: {}, invoices: {}, sequences: {}, cashSessions: {}, openSessionByRegister: {}, provisionalCount: {} };
}

const REGISTER_TYPES: ReadonlySet<string> = new Set<RegisterCommand['type']>([
  'bill.open', 'bill.cancel', 'bill.provisional', 'bill.issue', 'payment.add', 'payment.void', 'payment.card.start', 'payment.card.status', 'payment.voucher', 'payment.voucher.reversed', 'voucher.issued', 'payment.deposit', 'payment.deposit.reversed', 'order.close',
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

/** Befehle, die nur die Bridge selbst erzeugt; von Geräten abgelehnt (PAY-005) */
export const SYSTEM_COMMAND_TYPES: ReadonlySet<string> = new Set<RegisterCommand['type']>(['payment.card.status', 'payment.voucher', 'payment.voucher.reversed', 'voucher.issued', 'payment.deposit', 'payment.deposit.reversed']);

/** Noch nicht abgeschlossene Kartenerstattungen einer Zahlung (reservieren ihren Betrag) */
export function pendingCardRefundCents(reg: RegisterState, paymentId: string): number {
  return Object.values(reg.cardRefunds ?? {}).reduce((sum, r) => (r.originalPaymentId === paymentId && isInFlight(r.status) ? sum + r.amountCents : sum), 0);
}

/** Kartenzahlungen und -erstattungen, bei denen die Bridge den Anbieter fragen muss (PAY-007) */
export function cardWork(state: LocationState): { kind: 'PAYMENT' | 'REFUND'; paymentId: string; status: string }[] {
  const reg = state.register;
  if (!reg) return [];
  const out: { kind: 'PAYMENT' | 'REFUND'; paymentId: string; status: string }[] = [];
  for (const b of Object.values(reg.bills)) for (const p of b.payments) if (p.method === 'CARD' && isInFlight(p.status)) out.push({ kind: 'PAYMENT', paymentId: p.paymentId, status: p.status });
  for (const r of Object.values(reg.cardRefunds ?? {})) if (isInFlight(r.status)) out.push({ kind: 'REFUND', paymentId: r.refundId, status: r.status });
  return out;
}

/** Stornierte Gutscheinzahlungen, deren Betrag die Bridge in der Cloud zurückbuchen muss */
export function voucherWork(state: LocationState): { paymentId: string; voucherId: string }[] {
  const out: { paymentId: string; voucherId: string }[] = [];
  for (const b of Object.values(state.register?.bills ?? {})) for (const p of b.payments) if (p.method === 'VOUCHER' && p.voucherReversal === 'PENDING' && p.voucherId) out.push({ paymentId: p.paymentId, voucherId: p.voucherId });
  return out;
}

/** Verkaufte Gutscheine, die die Bridge noch in der Cloud ausgeben und drucken muss */
/** Stornierte Anzahlungszahlungen, deren Rückbuchung in der Cloud noch aussteht (Modul 3.7) */
export function depositWork(state: LocationState): { paymentId: string; depositId: string }[] {
  const out: { paymentId: string; depositId: string }[] = [];
  for (const b of Object.values(state.register?.bills ?? {})) for (const p of b.payments) if (p.method === 'DEPOSIT' && p.depositReversal === 'PENDING' && p.depositId) out.push({ paymentId: p.paymentId, depositId: p.depositId });
  return out;
}

export function voucherSaleWork(state: LocationState): VoucherSale[] {
  return Object.values(state.register?.voucherSales ?? {}).filter((v) => v.status === 'PENDING');
}

/** Gutscheinartikel einer Bestellung (Modul 3.6b) */
const voucherLineIds = (o: Order) => new Set(o.lines.filter((l) => l.product.voucher).map((l) => l.lineId));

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
    case 'payment.card.start': {
      requirePermission(ctx, 'payment.create');
      const b = openBill(c.billId);
      if (findPayment(c.paymentId) || reg.cardRefunds?.[c.paymentId]) reject('PAYMENT_EXISTS', { paymentId: c.paymentId });
      const st = stamp();
      // im Schulungsmodus wird keine echte Karte belastet (INV-017)
      if (st.training) reject('PAYMENT_NOT_ALLOWED', { training: true });
      const terminalId = st.card?.terminalId ?? reject('CARD_TERMINAL_MISSING');
      // ein Kartenversuch zur Zeit je Teilbeleg; neuer Versuch erst nach definitivem Ausgang (PAY-007)
      const running = b.payments.find((x) => x.method === 'CARD' && isInFlight(x.status));
      if (running) reject('PAYMENT_IN_PROGRESS', { paymentId: running.paymentId, status: running.status });
      assertPaymentAmount(billCoverage(b).payableCents, c.amountCents, c.tipCents);
      const p: Payment = {
        paymentId: c.paymentId, billId: b.billId, method: 'CARD', status: 'CREATED', amountCents: c.amountCents, tipCents: c.tipCents, refundedCents: 0,
        givenCents: null, changeCents: 0, reference: null, cashSessionId: null, at, by: env.actorId, terminalId, providerPaymentId: null,
      };
      b.payments.push(p);
      events.push({ type: 'card.changed', kind: 'PAYMENT', paymentId: p.paymentId, status: p.status });
      billChanged(b);
      return;
    }
    case 'payment.card.status': {
      const f = stamp().cardStatus ?? reject('STAMP_MISSING', { field: 'cardStatus' });
      // Erstattungsstände entstehen nur aus Erstattungen, nie direkt (PAY-005)
      if (f.status === 'PARTIALLY_REFUNDED' || f.status === 'REFUNDED') reject('PAYMENT_NOT_ALLOWED', { status: f.status });
      const refund = reg.cardRefunds?.[c.paymentId];
      if (refund) {
        const t = transitionPayment(refund.status, f.status);
        if (t.kind === 'ignore') return reject('PAYMENT_STATUS_STALE', { status: refund.status });
        const before = refund.status;
        refund.status = t.status;
        if (f.providerPaymentId) refund.providerRefundId = f.providerPaymentId;
        if (t.status === 'SUCCEEDED') {
          const orig = findPayment(refund.originalPaymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: refund.originalPaymentId });
          orig.p.status = statusAfterRefund(orig.p, refund.amountCents);
          orig.p.refundedCents += refund.amountCents;
          billChanged(orig.b);
        }
        h.audit({ action: 'payment.card.refund.status', resourceType: 'payment', resourceId: refund.refundId, before: { status: before }, after: { status: t.status, source: f.source, failureCode: f.failureCode, amountCents: refund.amountCents }, reason: null });
        events.push({ type: 'card.changed', kind: 'REFUND', paymentId: refund.refundId, status: refund.status });
        return;
      }
      const { b, p } = findPayment(c.paymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: c.paymentId });
      if (p.method !== 'CARD') reject('PAYMENT_NOT_ALLOWED', { method: p.method });
      const t = transitionPayment(p.status, f.status);
      if (t.kind === 'ignore') return reject('PAYMENT_STATUS_STALE', { status: p.status });
      const before = p.status;
      p.status = t.status;
      if (f.providerPaymentId) p.providerPaymentId = f.providerPaymentId;
      if (t.status === 'SUCCEEDED') {
        // Trinkgeld am Terminal (PAY-010); Terminalbeleg-Nr. als Referenz
        if (f.tipCents !== null) p.tipCents = f.tipCents;
        if (f.reference) p.reference = f.reference;
      }
      h.audit({ action: 'payment.card.status', resourceType: 'payment', resourceId: p.paymentId, before: { status: before }, after: { status: t.status, source: f.source, failureCode: f.failureCode, amountCents: p.amountCents, tipCents: p.tipCents }, reason: null });
      events.push({ type: 'card.changed', kind: 'PAYMENT', paymentId: p.paymentId, status: p.status });
      billChanged(b);
      return;
    }
    case 'payment.voucher': {
      requirePermission(ctx, 'voucher.redeem');
      const st = stamp();
      const f = st.voucher ?? reject('STAMP_MISSING', { field: 'voucher' });
      // kein echter Gutschein im Schulungsmodus (INV-017)
      if (st.training) reject('PAYMENT_NOT_ALLOWED', { training: true });
      const b = openBill(c.billId);
      if (findPayment(c.paymentId)) reject('PAYMENT_EXISTS', { paymentId: c.paymentId });
      if (f.amountCents !== c.amountCents) reject('VALIDATION', { field: 'amountCents' });
      // Gutschein nicht mit Gutschein bezahlen (Umgehung der Gültigkeit, DEC-065)
      if (voucherLineIds(h.order(b.orderId)).size > 0) reject('PAYMENT_NOT_ALLOWED', { method: 'VOUCHER', reason: 'voucher_sale' });
      // Gutschein deckt höchstens den offenen Betrag; kein Rückgeld und kein Trinkgeld (DEC-065)
      assertPaymentAmount(billCoverage(b).payableCents, c.amountCents, 0);
      const p: Payment = {
        paymentId: c.paymentId, billId: b.billId, method: 'VOUCHER', status: 'SUCCEEDED', amountCents: c.amountCents, tipCents: 0, refundedCents: 0,
        givenCents: null, changeCents: 0, reference: `…${f.codeLast4}`, cashSessionId: null, at, by: env.actorId, voucherId: f.voucherId, voucherReversal: null,
      };
      b.payments.push(p);
      h.audit({ action: 'payment.voucher', resourceType: 'payment', resourceId: p.paymentId, before: null, after: { voucherId: f.voucherId, codeLast4: f.codeLast4, amountCents: c.amountCents, balanceAfterCents: f.balanceAfterCents }, reason: null });
      billChanged(b);
      return;
    }
    case 'payment.voucher.reversed': {
      const { p } = findPayment(c.paymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: c.paymentId });
      if (p.method !== 'VOUCHER' || p.voucherReversal !== 'PENDING') reject('PAYMENT_NOT_ALLOWED', { method: p.method, reversal: p.voucherReversal ?? null });
      p.voucherReversal = 'DONE';
      h.audit({ action: 'payment.voucher.reversed', resourceType: 'payment', resourceId: p.paymentId, before: { reversal: 'PENDING' }, after: { reversal: 'DONE', voucherId: p.voucherId, amountCents: p.amountCents }, reason: null });
      return;
    }
    case 'payment.deposit': {
      requirePermission(ctx, 'payment.create');
      const st = stamp();
      const f = st.deposit ?? reject('STAMP_MISSING', { field: 'deposit' });
      if (st.training) reject('PAYMENT_NOT_ALLOWED', { training: true });
      const b = openBill(c.billId);
      if (findPayment(c.paymentId)) reject('PAYMENT_EXISTS', { paymentId: c.paymentId });
      if (f.amountCents !== c.amountCents) reject('VALIDATION', { field: 'amountCents' });
      // Anzahlung nicht in einen Gutschein umwandeln (sonst Erstattungs- und Verfallsregeln umgangen)
      if (voucherLineIds(h.order(b.orderId)).size > 0) reject('PAYMENT_NOT_ALLOWED', { method: 'DEPOSIT', reason: 'voucher_sale' });
      // höchstens der offene Betrag; kein Rückgeld, kein Trinkgeld aus der Anzahlung (Rest bleibt Guthaben)
      assertPaymentAmount(billCoverage(b).payableCents, c.amountCents, 0);
      const p: Payment = {
        paymentId: c.paymentId, billId: b.billId, method: 'DEPOSIT', status: 'SUCCEEDED', amountCents: c.amountCents, tipCents: 0, refundedCents: 0,
        givenCents: null, changeCents: 0, reference: f.reference, cashSessionId: null, at, by: env.actorId, depositId: f.depositId, depositReversal: null,
      };
      b.payments.push(p);
      h.audit({ action: 'payment.deposit', resourceType: 'payment', resourceId: p.paymentId, before: null, after: { depositId: f.depositId, reference: f.reference, amountCents: c.amountCents, balanceAfterCents: f.balanceAfterCents }, reason: null });
      billChanged(b);
      return;
    }
    case 'payment.deposit.reversed': {
      const { p } = findPayment(c.paymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: c.paymentId });
      if (p.method !== 'DEPOSIT' || p.depositReversal !== 'PENDING') reject('PAYMENT_NOT_ALLOWED', { method: p.method, reversal: p.depositReversal ?? null });
      p.depositReversal = 'DONE';
      h.audit({ action: 'payment.deposit.reversed', resourceType: 'payment', resourceId: p.paymentId, before: { reversal: 'PENDING' }, after: { reversal: 'DONE', depositId: p.depositId, amountCents: p.amountCents }, reason: null });
      return;
    }
    case 'payment.void': {
      const found = findPayment(c.paymentId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: c.paymentId });
      const { b, p } = found;
      if (b.status !== 'OPEN') reject('BILL_NOT_OPEN', { billId: b.billId, status: b.status }); // nach Ausstellung nur per Gutschrift (INV-013)
      if (p.status !== 'SUCCEEDED') reject('PAYMENT_NOT_ALLOWED', { status: p.status });
      // Karte: Geld liegt beim Anbieter; zurück nur per Gutschrift mit Erstattung (PAY-011)
      if (p.method === 'CARD') reject('PAYMENT_NOT_ALLOWED', { method: 'CARD', use: 'invoice.credit' });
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
      if (p.method === 'VOUCHER' && p.voucherId) {
        // Betrag geht in der Cloud auf den Gutschein zurück (eigene Buchung, VOU-017)
        p.voucherReversal = 'PENDING';
        events.push({ type: 'voucher.reverse', paymentId: p.paymentId, voucherId: p.voucherId });
      }
      if (p.method === 'DEPOSIT' && p.depositId) {
        // Betrag geht in der Cloud auf die Anzahlung zurück (eigene Buchung, DEP-008)
        p.depositReversal = 'PENDING';
        events.push({ type: 'deposit.reverse', paymentId: p.paymentId, depositId: p.depositId });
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
      // Gutscheinverkauf (Modul 3.6b): nur ganze Einheiten; Teilung nach Betrag oder gleichmäßig nicht mit Gutscheinen
      const vIds = voucherLineIds(o);
      const sales: VoucherSale[] = [];
      if (vIds.size > 0 && invLines.some((l) => l.kind === 'SHARE')) reject('VALIDATION', { field: 'split', reason: 'voucher_sale' });
      for (const l of invLines) {
        if (l.kind !== 'ITEM' || !l.lineId || !vIds.has(l.lineId)) continue;
        if (l.quantity.den !== 1) reject('VALIDATION', { field: 'quantity', reason: 'voucher_sale' });
        const units = l.quantity.num;
        const amounts = allocateProportionally(l.grossCents, Array.from({ length: units }, () => 1));
        const ol = o.lines.find((x) => x.lineId === l.lineId)!;
        const done = Object.values(reg.voucherSales ?? {}).filter((v) => v.lineId === l.lineId).length;
        amounts.forEach((amountCents, k) => {
          if (amountCents <= 0) reject('VALIDATION', { field: 'amountCents', reason: 'voucher_sale' });
          sales.push({ saleKey: `${c.invoiceId}:${l.lineId}:${done + k + 1}`, invoiceId: c.invoiceId, lineId: l.lineId!, unit: done + k + 1, amountCents, kind: ol.product.openItem ? 'OPEN' : 'FIXED', status: 'PENDING', registerId: st.registerId, voucherId: null, codeLast4: null, validUntil: null, at, by: env.actorId });
        });
      }
      const totals = invoiceTotals(invLines, st.taxRounding);
      const settled = b.payments.filter((p) => isSettled(p.status));
      const payments: InvoicePayment[] = settled.map((p) => ({ paymentId: p.paymentId, method: p.method, amountCents: p.amountCents, tipCents: p.tipCents, reference: p.reference }));
      const type: InvoiceType = c.customer ? 'INVOICE' : 'RECEIPT';
      // Pflichtangaben der Belegvorlage (INV-006, INV-007, PRT-015): vor dem Vergeben der Nummer prüfen
      const rules = st.invoiceRules ?? DEFAULT_INVOICE_RULES;
      const missingIssuer = missingPartyFields(st.issuer, rules.issuer);
      if (missingIssuer.length > 0) reject('INVOICE_FIELDS_MISSING', { party: 'issuer', fields: missingIssuer });
      if (type === 'INVOICE') {
        const missingCustomer = missingPartyFields(c.customer, rules.customer);
        if (missingCustomer.length > 0) reject('INVOICE_FIELDS_MISSING', { party: 'customer', fields: missingCustomer });
      }
      const { snapshot } = issue({
        schemaVersion: INVOICE_SCHEMA_VERSION, invoiceId: c.invoiceId, type, training: st.training, tenantId: st.tenantId, locationId: s.locationId,
        businessDate: st.businessDate, issuedAt: at, issuedBy: env.actorId, deviceId: env.deviceId, locale: c.locale ?? st.locale,
        order: { orderId: o.orderId, number: o.number, serviceType: o.serviceType, tableIds: [...o.tableIds], guestCount: o.guestCount },
        saleContext: saleContextOf(o.serviceType), splitMode: b.part.mode, splitPart: b.splitPart, corrects: null, issuer: st.issuer, customer: c.customer,
        lines: invLines, taxRounding: st.taxRounding, ...totals, payments, tipCents: settled.reduce((sum, p) => sum + p.tipCents, 0),
      }, st);
      b.status = 'ISSUED';
      b.invoiceId = snapshot.invoiceId;
      // im Schulungsmodus entstehen keine echten Gutscheine (INV-017)
      if (!st.training && sales.length > 0) {
        reg.voucherSales ??= {};
        for (const v of sales) {
          reg.voucherSales[v.saleKey] = v;
          events.push({ type: 'voucher.sale', saleKey: v.saleKey });
        }
      }
      billChanged(b);
      h.touch(o);
      return;
    }
    case 'voucher.issued': {
      const f = stamp().voucherIssue ?? reject('STAMP_MISSING', { field: 'voucherIssue' });
      const v = reg.voucherSales?.[c.saleKey] ?? reject('VALIDATION', { field: 'saleKey' });
      if (v.status !== 'PENDING') reject('PAYMENT_NOT_ALLOWED', { saleKey: c.saleKey, status: v.status });
      v.status = 'ISSUED';
      v.voucherId = f.voucherId;
      v.codeLast4 = f.codeLast4;
      v.validUntil = f.validUntil;
      h.audit({ action: 'voucher.sold', resourceType: 'voucher', resourceId: f.voucherId, before: null, after: { saleKey: v.saleKey, invoiceId: v.invoiceId, amountCents: v.amountCents, kind: v.kind, codeLast4: f.codeLast4, validUntil: f.validUntil }, reason: null });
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
      // Gutscheinverkauf: erst den Gutschein im Backoffice stornieren; Gutschrift folgt mit Modul 3.8 (K-74)
      if (Object.values(reg.voucherSales ?? {}).some((v) => v.invoiceId === orig.invoiceId)) reject('PAYMENT_NOT_ALLOWED', { reason: 'voucher_sale' });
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
        if (findPayment(c.refund.paymentId) || reg.cardRefunds?.[c.refund.paymentId]) reject('PAYMENT_EXISTS', { paymentId: c.refund.paymentId });
        refundApprovedBy = authorize(ctx, env, 'payment.refund', (cons) => cons.maxAmountCents === undefined || refundCents <= cons.maxAmountCents);
        if (c.refund.method === 'CARD') {
          // nur auf eine Kartenzahlung dieses Belegs, höchstens deren offener Betrag (PAY-011)
          const origId = c.refund.originalPaymentId;
          if (!orig.payments.some((x) => x.paymentId === origId && x.method === 'CARD')) reject('PAYMENT_NOT_FOUND', { paymentId: origId });
          const found = findPayment(origId) ?? reject('PAYMENT_NOT_FOUND', { paymentId: origId });
          const available = refundableCents(found.p) - pendingCardRefundCents(reg, origId);
          if (refundCents > available) reject('PAYMENT_NOT_ALLOWED', { paymentId: origId, availableCents: available });
          const r: CardRefund = { refundId: c.refund.paymentId, originalPaymentId: origId, creditNoteId: c.invoiceId, amountCents: refundCents, status: 'CREATED', providerRefundId: null, at, by: env.actorId };
          (reg.cardRefunds ??= {})[r.refundId] = r;
          events.push({ type: 'card.changed', kind: 'REFUND', paymentId: r.refundId, status: r.status });
        }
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
