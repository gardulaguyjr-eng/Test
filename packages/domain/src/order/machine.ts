import { combineAllergens } from '../catalog.js';
import { computeLine, discountAmount, discountEquivalentBp, type Discount } from '../pricing.js';
import type { Command, CommandEnvelope, NewLine } from './commands.js';
import type {
  AuditHint,
  DomainEvent,
  KitchenTicketDraft,
  KitchenTicketItem,
  LocationState,
  MenuComponent,
  Order,
  OrderLine,
  TableState,
  TicketFlag,
} from './types.js';

/**
 * Zustandsautomat für Bestellungen und Tische (POS-*, TBL-005…007). Reine Funktion: gleicher Zustand +
 * gleicher Befehl → gleiches Ergebnis; die Bridge wendet Befehle der Reihe nach an (Journal mit locationSeq),
 * die Cloud kann denselben Verlauf nachspielen. Konfliktregeln: OFFLINE_STRATEGY §5 (OFF-008).
 */

/** Rechteprüfung, strukturell kompatibel mit `PermissionSet` aus `@boho/permissions` */
export interface Authorizer {
  has(key: string): boolean;
  constraintsFor(key: string): { maxDiscountBp?: number; ownOnly?: boolean; withinMinutes?: number } | null;
}
export interface ApplyContext {
  actor: Authorizer;
  /** Rechte der freigebenden Person (Manager-Freigabe, POS-016), falls vorhanden */
  approver?: Authorizer | null;
}

export type OrderErrorCode =
  | 'VALIDATION'
  | 'ORDER_EXISTS'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_NOT_OPEN'
  | 'LINE_EXISTS'
  | 'LINE_NOT_FOUND'
  | 'LINE_ALREADY_SENT'
  | 'LINE_NOT_SENT'
  | 'QUANTITY_EXCEEDED'
  | 'NOTHING_TO_SEND'
  | 'SEND_EXISTS'
  | 'SEND_NOT_FOUND'
  | 'TABLE_NOT_FOUND'
  | 'TABLE_OCCUPIED'
  | 'TABLE_HAS_ORDERS'
  | 'ORDER_HAS_SENT_LINES'
  | 'FORBIDDEN'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_INSUFFICIENT';
export interface OrderError {
  code: OrderErrorCode;
  details?: Record<string, unknown>;
}
export type ApplyResult = { ok: true; state: LocationState; events: DomainEvent[] } | { ok: false; error: OrderError };

class Reject extends Error {
  constructor(readonly error: OrderError) {
    super(error.code);
  }
}
const reject = (code: OrderErrorCode, details?: Record<string, unknown>): never => {
  throw new Reject({ code, ...(details ? { details } : {}) });
};

export function createLocationState(locationId: string, tableIds: readonly string[]): LocationState {
  const tables: Record<string, TableState> = {};
  for (const id of tableIds) tables[id] = { tableId: id, status: 'FREE', orderIds: [], lastActivityAt: null };
  return { locationId, orders: {}, tables, nextOrderNumber: 1, nextTicketNumber: 1 };
}

/** Neue Tische aus den Stammdaten übernehmen, ohne laufende Belegungen anzutasten (OFF-020) */
export function syncTables(state: LocationState, tableIds: readonly string[]): LocationState {
  const next = structuredClone(state);
  for (const id of tableIds) next.tables[id] ??= { tableId: id, status: 'FREE', orderIds: [], lastActivityAt: null };
  return next;
}

// ---------------------------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------------------------

const MAX_QTY = 999;
const MAX_TEXT = 200;
const isQty = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_QTY;
const checkText = (field: string, v: string | null | undefined) => {
  if (v !== null && v !== undefined && v.length > MAX_TEXT) reject('VALIDATION', { field });
};
const checkSeat = (s: number | null | undefined) => {
  if (s !== null && s !== undefined && (!Number.isInteger(s) || s < 1 || s > 99)) reject('VALIDATION', { field: 'seat' });
};
const reasonRequired = (r: string) => {
  if (!r.trim()) reject('VALIDATION', { field: 'reason' });
  checkText('reason', r);
};

/** Wirksame Menge (ohne stornierte und zurückgenommene Einheiten) */
export const activeQuantity = (l: OrderLine) => l.quantity - l.voidedQuantity - l.returnedQuantity;
/** Hat die Position etwas in der Küche (gesendet), auch nur teilweise bei Menüs? */
export const isSent = (l: OrderLine) => (l.components ? l.components.some((c) => c.kitchen === 'SENT') : l.kitchen === 'SENT');
const isFullyPending = (l: OrderLine) => (l.components ? l.components.every((c) => c.kitchen !== 'SENT') : l.kitchen !== 'SENT');

type Check = (c: NonNullable<ReturnType<Authorizer['constraintsFor']>>, who: 'actor' | 'approver') => boolean;
/**
 * Prüft eine Permission für den Mitarbeiter; reicht sie nicht, für die freigebende Person (POS-016).
 * Ergebnis: `approvedBy` gesetzt, wenn die Freigabe nötig war.
 */
function authorize(ctx: ApplyContext, env: CommandEnvelope, key: string, check: Check = () => true): string | null {
  const ok = (a: Authorizer | null | undefined, who: 'actor' | 'approver') => {
    const c = a?.constraintsFor(key) ?? null;
    return a?.has(key) === true && c !== null && check(c, who);
  };
  if (ok(ctx.actor, 'actor')) return null;
  if (!ctx.approver || !env.approvedBy) return reject(ctx.actor.has(key) ? 'APPROVAL_REQUIRED' : 'FORBIDDEN', { permission: key });
  if (!ok(ctx.approver, 'approver')) return reject('APPROVAL_INSUFFICIENT', { permission: key });
  return env.approvedBy;
}
/** Grundrecht ohne Freigabe-Möglichkeit für einfache Bedienschritte */
function requirePermission(ctx: ApplyContext, key: string) {
  if (!ctx.actor.has(key)) reject('FORBIDDEN', { permission: key });
}

/** Bruttobetrag der aktiven Menge vor Rabatt */
export function lineGross(l: OrderLine, qty = activeQuantity(l)): number {
  if (qty <= 0) return 0;
  const mods = l.modifiers.reduce((s, m) => s + m.priceDeltaCents * m.quantity, 0);
  const comps = (l.components ?? []).reduce((s, c) => s + c.surchargeCents + c.modifiers.reduce((x, m) => x + m.priceDeltaCents * m.quantity, 0), 0);
  return computeLine({ unitPriceCents: l.product.unitPriceCents, quantity: qty, modifierDeltaCents: mods + comps }).grossBeforeDiscountCents;
}

function discountWithinLimit(gross: number, d: Discount): Check {
  return (c) => c.maxDiscountBp === undefined || discountEquivalentBp(gross, discountAmount(gross, d)) <= c.maxDiscountBp;
}

// ---------------------------------------------------------------------------------------------
// Anwenden
// ---------------------------------------------------------------------------------------------

export function applyCommand(state: LocationState, env: CommandEnvelope, ctx: ApplyContext): ApplyResult {
  const s = structuredClone(state);
  const events: DomainEvent[] = [];
  try {
    handle(s, env, ctx, events);
    return { ok: true, state: s, events };
  } catch (e) {
    if (e instanceof Reject) return { ok: false, error: e.error };
    if (e instanceof Error && e.name === 'DomainError') return { ok: false, error: { code: 'VALIDATION', details: { message: e.message } } };
    throw e;
  }
}

function handle(s: LocationState, env: CommandEnvelope, ctx: ApplyContext, events: DomainEvent[]): void {
  const c: Command = env.command;
  const at = env.issuedAt;
  const audit = (a: Omit<AuditHint, 'approvedBy'>, approvedBy: string | null = null) => events.push({ type: 'audit', audit: { ...a, approvedBy } });
  const touch = (o: Order) => {
    o.version += 1;
    o.lastActivityAt = at;
    for (const t of o.tableIds) if (s.tables[t]) s.tables[t].lastActivityAt = at;
    events.push({ type: 'order.changed', orderId: o.orderId, version: o.version });
  };
  const setTable = (t: TableState) => {
    const status = t.orderIds.length ? 'OCCUPIED' : t.status === 'OCCUPIED' ? 'CLEANING' : t.status;
    if (status !== t.status) {
      t.status = status;
      events.push({ type: 'table.changed', tableId: t.tableId, status });
    }
  };
  const order = (id: string): Order => {
    const o = s.orders[id];
    if (!o) return reject('ORDER_NOT_FOUND', { orderId: id });
    if (o.status !== 'OPEN') return reject('ORDER_NOT_OPEN', { orderId: id, status: o.status });
    return o;
  };
  const line = (o: Order, id: string): OrderLine => o.lines.find((l) => l.lineId === id) ?? reject('LINE_NOT_FOUND', { lineId: id });
  /** Zieltische prüfen: vorhanden und frei bzw. schon von dieser Bestellung belegt (Konfliktregel §5) */
  const claimTables = (o: Order, tableIds: string[]) => {
    if (new Set(tableIds).size !== tableIds.length) reject('VALIDATION', { field: 'tableIds' });
    for (const id of tableIds) {
      const t = s.tables[id] ?? reject('TABLE_NOT_FOUND', { tableId: id });
      if (t.orderIds.some((x) => x !== o.orderId)) reject('TABLE_OCCUPIED', { tableId: id });
    }
  };
  const assignTables = (o: Order, tableIds: string[]) => {
    for (const id of o.tableIds) {
      const t = s.tables[id]!;
      t.orderIds = t.orderIds.filter((x) => x !== o.orderId);
      setTable(t);
    }
    o.tableIds = [...tableIds];
    for (const id of tableIds) {
      const t = s.tables[id]!;
      if (!t.orderIds.includes(o.orderId)) t.orderIds.push(o.orderId);
      t.lastActivityAt = at;
      setTable(t);
    }
  };
  const releaseTables = (o: Order) => assignTables(o, []);

  switch (c.type) {
    case 'order.open': {
      requirePermission(ctx, 'order.create');
      if (s.orders[c.orderId]) reject('ORDER_EXISTS', { orderId: c.orderId });
      if (c.serviceType === 'TABLE' ? c.tableIds.length === 0 : c.tableIds.length > 0) reject('VALIDATION', { field: 'tableIds' });
      if (c.guestCount !== null && !isQty(c.guestCount)) reject('VALIDATION', { field: 'guestCount' });
      checkText('customerName', c.customerName);
      const o: Order = {
        orderId: c.orderId, number: s.nextOrderNumber++, serviceType: c.serviceType, tableIds: [], guestCount: c.guestCount,
        customerName: c.customerName, pickupAt: c.pickupAt, status: 'OPEN', ownerId: env.actorId, openedAt: at, lastActivityAt: at,
        lines: [], discount: null, allergyNotes: [], sends: [], version: 0,
      };
      claimTables(o, c.tableIds);
      s.orders[o.orderId] = o;
      assignTables(o, c.tableIds);
      touch(o);
      return;
    }
    case 'order.setGuests': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      if (!isQty(c.guestCount)) reject('VALIDATION', { field: 'guestCount' });
      o.guestCount = c.guestCount;
      touch(o);
      return;
    }
    case 'order.addLine': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      const n = c.line;
      // gleichzeitiges Hinzufügen auf zwei Geräten ist additiv und kein Konflikt (§5)
      if (o.lines.some((l) => l.lineId === n.lineId)) reject('LINE_EXISTS', { lineId: n.lineId });
      validateNewLine(n);
      let approvedBy: string | null = null;
      if (n.product.openItem || n.product.manualPrice) approvedBy = authorize(ctx, env, 'order.price.override');
      const kitchen = n.hold ? 'HELD' : 'PENDING';
      const components: MenuComponent[] | null = n.components ? n.components.map((x) => ({ ...x, kitchen, sentAt: null })) : null;
      o.lines.push({
        lineId: n.lineId, product: n.product, quantity: n.quantity, modifiers: n.modifiers, note: n.note, kitchenNote: n.kitchenNote,
        seat: n.seat, courseId: n.courseId, kitchen, components, voidedQuantity: 0, returnedQuantity: 0, discount: null,
        addedBy: env.actorId, addedAt: at, sentAt: null,
      });
      if (n.product.openItem || n.product.manualPrice) {
        audit({ action: 'order.price.override', resourceType: 'order_line', resourceId: n.lineId, before: null, after: { name: n.product.name, unitPriceCents: n.product.unitPriceCents, openItem: n.product.openItem }, reason: null }, approvedBy);
      }
      touch(o);
      return;
    }
    case 'order.updateLine': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      const l = line(o, c.lineId);
      // gesendete Positionen werden nicht geändert, nur storniert (§5, POS-004/005)
      if (!isFullyPending(l)) reject('LINE_ALREADY_SENT', { lineId: l.lineId });
      const ch = c.changes;
      if (ch.quantity !== undefined && !isQty(ch.quantity)) reject('VALIDATION', { field: 'quantity' });
      checkText('note', ch.note);
      checkText('kitchenNote', ch.kitchenNote);
      checkSeat(ch.seat);
      if (ch.quantity !== undefined) l.quantity = ch.quantity;
      if (ch.note !== undefined) l.note = ch.note;
      if (ch.kitchenNote !== undefined) l.kitchenNote = ch.kitchenNote;
      if (ch.seat !== undefined) l.seat = ch.seat;
      if (ch.courseId !== undefined) l.courseId = ch.courseId;
      if (ch.modifiers !== undefined) l.modifiers = ch.modifiers;
      touch(o);
      return;
    }
    case 'order.removeLine': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      const l = line(o, c.lineId);
      if (!isFullyPending(l)) reject('LINE_ALREADY_SENT', { lineId: l.lineId });
      o.lines = o.lines.filter((x) => x !== l);
      touch(o);
      return;
    }
    case 'order.holdLines': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      for (const id of c.lineIds) {
        const l = line(o, id);
        const target = c.held ? 'HELD' : 'PENDING';
        if (l.components) {
          for (const comp of l.components) if (comp.kitchen !== 'SENT') comp.kitchen = target;
        } else {
          if (l.kitchen === 'SENT') reject('LINE_ALREADY_SENT', { lineId: id });
          l.kitchen = target;
        }
      }
      touch(o);
      return;
    }
    case 'order.send':
    case 'order.fireCourse': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      if (o.sends.some((x) => x.sendId === c.sendId)) reject('SEND_EXISTS', { sendId: c.sendId });
      // Senden: alle offenen (nicht gehaltenen) bzw. die gewählten; Gang abrufen: alle noch nicht gesendeten des Gangs (POS-009)
      const units: { l: OrderLine; comp: MenuComponent | null }[] = [];
      const pick = (l: OrderLine) => {
        if (activeQuantity(l) <= 0) return;
        if (l.components) {
          for (const comp of l.components) {
            if (comp.kitchen === 'SENT') continue;
            if (c.type === 'order.fireCourse' ? comp.courseId === c.courseId : comp.kitchen === 'PENDING') units.push({ l, comp });
          }
        } else if (l.kitchen !== 'SENT') {
          if (c.type === 'order.fireCourse' ? l.courseId === c.courseId : l.kitchen === 'PENDING') units.push({ l, comp: null });
        }
      };
      if (c.type === 'order.send' && c.lineIds) {
        for (const id of c.lineIds) {
          const l = line(o, id);
          if (!l.components && l.kitchen === 'HELD') l.kitchen = 'PENDING';
          if (l.components) for (const comp of l.components) if (comp.kitchen === 'HELD') comp.kitchen = 'PENDING';
          pick(l);
        }
      } else for (const l of o.lines) pick(l);
      if (units.length === 0) reject('NOTHING_TO_SEND');
      const flags: TicketFlag[] = o.sends.length > 0 ? ['RESEND'] : [];
      const tickets = buildTickets(s, o, c.sendId, at, env.actorId, flags, units.map(({ l, comp }) => item(l, comp, activeQuantity(l))));
      for (const { l, comp } of units) {
        if (comp) { comp.kitchen = 'SENT'; comp.sentAt = at; } else l.kitchen = 'SENT';
        l.sentAt ??= at;
      }
      o.sends.push({ sendId: c.sendId, at, ticketIds: tickets.map((t) => t.ticketId), units: units.map(({ l, comp }) => ({ lineId: l.lineId, componentId: comp?.componentId ?? null })) });
      for (const t of tickets) events.push({ type: 'kitchen.ticket', ticket: t });
      touch(o);
      return;
    }
    case 'order.resend': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      if (o.sends.some((x) => x.sendId === c.sendId)) reject('SEND_EXISTS', { sendId: c.sendId });
      const original = o.sends.find((x) => x.sendId === c.ofSendId) ?? reject('SEND_NOT_FOUND', { sendId: c.ofSendId });
      // Nachdruck mit aktuellem Stand der Positionen dieses Sendevorgangs (POS-010, PRT-010)
      const items: KitchenTicketItem[] = [];
      for (const u of original.units) {
        const l = o.lines.find((x) => x.lineId === u.lineId);
        if (!l || activeQuantity(l) <= 0) continue; // inzwischen storniert oder verschoben
        const comp = u.componentId ? l.components?.find((x) => x.componentId === u.componentId) ?? null : null;
        items.push(item(l, comp, activeQuantity(l)));
      }
      if (items.length === 0) reject('NOTHING_TO_SEND');
      const tickets = buildTickets(s, o, c.sendId, at, env.actorId, ['REPRINT'], items);
      o.sends.push({ sendId: c.sendId, at, ticketIds: tickets.map((t) => t.ticketId), units: [] });
      for (const t of tickets) events.push({ type: 'kitchen.ticket', ticket: t });
      touch(o);
      return;
    }
    case 'order.voidLine':
    case 'order.returnLine': {
      const o = order(c.orderId);
      const l = line(o, c.lineId);
      reasonRequired(c.reason);
      if (!isQty(c.quantity)) reject('VALIDATION', { field: 'quantity' });
      if (!isSent(l)) reject('LINE_NOT_SENT', { lineId: l.lineId }); // ungesendete einfach entfernen (POS-004)
      if (c.quantity > activeQuantity(l)) reject('QUANTITY_EXCEEDED', { available: activeQuantity(l) });
      // Storno und Retoure brauchen order.cancel; Einschränkungen „nur eigene“ und Frist nach dem Senden (PERM-004)
      const minutesSinceSent = (Date.parse(at) - Date.parse(l.sentAt ?? at)) / 60_000;
      const approvedBy = authorize(ctx, env, 'order.cancel', (cons, who) =>
        (!cons.ownOnly || (who === 'actor' ? l.addedBy === env.actorId : true)) && (cons.withinMinutes === undefined || minutesSinceSent <= cons.withinMinutes));
      const before = { quantity: l.quantity, voidedQuantity: l.voidedQuantity, returnedQuantity: l.returnedQuantity };
      if (c.type === 'order.voidLine') {
        l.voidedQuantity += c.quantity;
        // Storno-Bon für die Küche (POS-005, PRT-010)
        const units = l.components ? l.components.filter((x) => x.kitchen === 'SENT').map((comp) => item(l, comp, c.quantity)) : [item(l, null, c.quantity)];
        const tickets = buildTickets(s, o, `${env.eventId}`, at, env.actorId, ['VOID'], units);
        for (const t of tickets) events.push({ type: 'kitchen.ticket', ticket: t });
      } else {
        // Retoure: serviert/reklamiert, kein Küchenbon; in Berichten vom Storno getrennt (POS-011)
        l.returnedQuantity += c.quantity;
      }
      audit({ action: c.type === 'order.voidLine' ? 'order.line.voided' : 'order.line.returned', resourceType: 'order_line', resourceId: l.lineId, before, after: { quantity: l.quantity, voidedQuantity: l.voidedQuantity, returnedQuantity: l.returnedQuantity }, reason: c.reason }, approvedBy);
      touch(o);
      return;
    }
    case 'order.setLineDiscount':
    case 'order.setDiscount': {
      const o = order(c.orderId);
      reasonRequired(c.reason);
      const target = c.type === 'order.setLineDiscount' ? line(o, c.lineId) : null;
      const gross = target ? lineGross(target) : o.lines.reduce((sum, l) => sum + lineGross(l) - lineDiscountCents(l), 0);
      let approvedBy: string | null = null;
      if (c.discount) {
        validateDiscount(c.discount, gross);
        approvedBy = authorize(ctx, env, 'order.discount', discountWithinLimit(gross, c.discount));
      } else requirePermission(ctx, 'order.discount');
      const before = (target ?? o).discount;
      const after = c.discount ? { discount: c.discount, reason: c.reason } : null;
      if (target) target.discount = after; else o.discount = after;
      audit({ action: c.discount ? 'order.discount.set' : 'order.discount.removed', resourceType: target ? 'order_line' : 'order', resourceId: target?.lineId ?? o.orderId, before, after, reason: c.reason }, approvedBy);
      touch(o);
      return;
    }
    case 'order.setAllergyNote': {
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      checkSeat(c.seat);
      checkText('note', c.note);
      o.allergyNotes = o.allergyNotes.filter((n) => n.seat !== c.seat);
      if (c.note?.trim()) o.allergyNotes.push({ seat: c.seat, note: c.note.trim() });
      o.allergyNotes.sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
      touch(o);
      return;
    }
    case 'order.move': {
      // ganze Bestellung umsetzen oder Tische trennen; Zahlungen bleiben an der Bestellung (TBL-006/007, §5)
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      if (o.serviceType !== 'TABLE' || c.toTableIds.length === 0) reject('VALIDATION', { field: 'toTableIds' });
      claimTables(o, c.toTableIds);
      const before = [...o.tableIds];
      assignTables(o, c.toTableIds);
      audit({ action: 'order.moved', resourceType: 'order', resourceId: o.orderId, before: { tableIds: before }, after: { tableIds: o.tableIds }, reason: null });
      touch(o);
      return;
    }
    case 'order.moveLines': {
      requirePermission(ctx, 'order.edit');
      const from = order(c.orderId);
      const to = order(c.toOrderId);
      if (from === to || c.lineIds.length === 0 || new Set(c.lineIds).size !== c.lineIds.length) reject('VALIDATION', { field: 'lineIds' });
      const moving = c.lineIds.map((id) => line(from, id));
      from.lines = from.lines.filter((l) => !moving.includes(l));
      to.lines.push(...moving);
      audit({ action: 'order.lines.moved', resourceType: 'order', resourceId: from.orderId, before: { orderId: from.orderId }, after: { orderId: to.orderId, lineIds: c.lineIds }, reason: null });
      touch(from);
      touch(to);
      return;
    }
    case 'order.merge': {
      // Tische zusammenlegen (TBL-006): Positionen, Tische und Allergiehinweise gehen auf die Zielbestellung über
      requirePermission(ctx, 'order.edit');
      const from = order(c.orderId);
      const into = order(c.intoOrderId);
      if (from === into) reject('VALIDATION', { field: 'intoOrderId' });
      if (into.serviceType !== 'TABLE' || from.serviceType !== 'TABLE') reject('VALIDATION', { field: 'serviceType' });
      into.lines.push(...from.lines);
      into.allergyNotes.push(...from.allergyNotes.filter((n) => !into.allergyNotes.some((x) => x.seat === n.seat && x.note === n.note)));
      into.guestCount = (into.guestCount ?? 0) + (from.guestCount ?? 0) || null;
      const tables = [...into.tableIds, ...from.tableIds.filter((t) => !into.tableIds.includes(t))];
      from.lines = [];
      releaseTables(from);
      from.status = 'MERGED';
      assignTables(into, tables);
      audit({ action: 'order.merged', resourceType: 'order', resourceId: from.orderId, before: null, after: { intoOrderId: into.orderId }, reason: null });
      touch(from);
      touch(into);
      return;
    }
    case 'order.transfer': {
      const o = order(c.orderId);
      const approvedBy = authorize(ctx, env, 'order.transfer', (cons, who) => !cons.ownOnly || who === 'approver' || o.ownerId === env.actorId);
      const before = o.ownerId;
      o.ownerId = c.toEmployeeId;
      audit({ action: 'order.transferred', resourceType: 'order', resourceId: o.orderId, before: { ownerId: before }, after: { ownerId: o.ownerId }, reason: null }, approvedBy);
      touch(o);
      return;
    }
    case 'order.cancel': {
      // nur ohne gesendete Positionen (sonst Storno je Position); gibt den Tisch frei
      requirePermission(ctx, 'order.edit');
      const o = order(c.orderId);
      reasonRequired(c.reason);
      if (o.lines.some(isSent)) reject('ORDER_HAS_SENT_LINES');
      o.status = 'CANCELLED';
      releaseTables(o);
      audit({ action: 'order.cancelled', resourceType: 'order', resourceId: o.orderId, before: { lines: o.lines.length }, after: { status: 'CANCELLED' }, reason: c.reason });
      touch(o);
      return;
    }
    case 'table.setStatus': {
      requirePermission(ctx, 'order.edit');
      const t = s.tables[c.tableId] ?? reject('TABLE_NOT_FOUND', { tableId: c.tableId });
      if (t.orderIds.length) reject('TABLE_HAS_ORDERS', { tableId: t.tableId });
      if (t.status !== c.status) {
        t.status = c.status;
        events.push({ type: 'table.changed', tableId: t.tableId, status: c.status });
      }
      return;
    }
  }
}

/** Positionsrabatt auf die aktive Menge */
export function lineDiscountCents(l: OrderLine): number {
  return l.discount ? discountAmount(lineGross(l), l.discount.discount) : 0;
}

function validateDiscount(d: Discount, gross: number) {
  if (d.kind === 'PERCENT' ? !Number.isInteger(d.bp) || d.bp < 1 || d.bp > 10_000 : !Number.isInteger(d.cents) || d.cents < 1 || d.cents > gross) {
    reject('VALIDATION', { field: 'discount' });
  }
}

function validateNewLine(n: NewLine) {
  if (!isQty(n.quantity)) reject('VALIDATION', { field: 'quantity' });
  if (!Number.isSafeInteger(n.product.unitPriceCents) || n.product.unitPriceCents < 0) reject('VALIDATION', { field: 'unitPriceCents' });
  // offene Artikel dürfen auf eine Vorlage des Katalogs verweisen (Steuerklasse, Station); Pflicht prüft die Bridge
  if (!n.product.openItem && n.product.productId === null) reject('VALIDATION', { field: 'productId' });
  checkText('note', n.note);
  checkText('kitchenNote', n.kitchenNote);
  checkSeat(n.seat);
  for (const m of [...n.modifiers, ...(n.components ?? []).flatMap((x) => x.modifiers)]) {
    if (!isQty(m.quantity) || !Number.isSafeInteger(m.priceDeltaCents)) reject('VALIDATION', { field: 'modifiers' });
  }
  if (n.components && (n.components.length === 0 || new Set(n.components.map((x) => x.componentId)).size !== n.components.length)) reject('VALIDATION', { field: 'components' });
  // Preis muss berechenbar sein (keine negative Position)
  computeLine({ unitPriceCents: n.product.unitPriceCents, quantity: n.quantity, modifierDeltaCents: n.modifiers.reduce((x, m) => x + m.priceDeltaCents * m.quantity, 0) });
}

function item(l: OrderLine, comp: MenuComponent | null, quantity: number): KitchenTicketItem {
  const p = comp ? comp.product : l.product;
  const mods = comp ? comp.modifiers : l.modifiers;
  return {
    lineId: l.lineId,
    componentId: comp?.componentId ?? null,
    quantity,
    name: p.kitchenName,
    modifiers: mods.map((m) => (m.quantity > 1 ? `${m.quantity}x ${m.kitchenName}` : m.kitchenName)),
    note: l.kitchenNote,
    seat: l.seat,
    courseId: comp ? comp.courseId : l.courseId,
    allergenKeys: combineAllergens(p.allergenKeys, ...mods.map((m) => m.allergenKeys)),
  };
}

/** Ein Bon je Produktionsstation (Sammelbon; Einzelbon teilt die Bridge über `splitTickets`) */
function buildTickets(s: LocationState, o: Order, sendId: string, at: string, staffId: string, flags: TicketFlag[], items: KitchenTicketItem[]): KitchenTicketDraft[] {
  const byStation = new Map<string, KitchenTicketItem[]>();
  for (const it of items) {
    const ln = o.lines.find((l) => l.lineId === it.lineId)!;
    const station = (it.componentId ? ln.components!.find((x) => x.componentId === it.componentId)!.product.stationId : ln.product.stationId) ?? '';
    byStation.set(station, [...(byStation.get(station) ?? []), it]);
  }
  return [...byStation.keys()].sort().map((station) => ({
    ticketId: `${sendId}:${station || 'none'}`,
    ticketNumber: s.nextTicketNumber++,
    sendId,
    orderId: o.orderId,
    orderNumber: o.number,
    stationId: station || null,
    serviceType: o.serviceType,
    tableIds: [...o.tableIds],
    customerName: o.customerName,
    guestCount: o.guestCount,
    staffId,
    createdAt: at,
    flags,
    items: byStation.get(station)!,
    allergyNotes: o.allergyNotes.map((n) => ({ ...n })),
  }));
}

/** Beträge einer Bestellung (Anzeige am POS; Rechnung in Phase 3) */
export function orderTotals(o: Order): { lines: { lineId: string; grossCents: number; discountCents: number }[]; orderDiscountCents: number; totalCents: number } {
  const lines = o.lines.map((l) => ({ lineId: l.lineId, grossCents: lineGross(l), discountCents: lineDiscountCents(l) }));
  const subtotal = lines.reduce((sum, l) => sum + l.grossCents - l.discountCents, 0);
  const orderDiscountCents = o.discount && subtotal > 0 ? Math.min(subtotal, discountAmount(subtotal, o.discount.discount)) : 0;
  return { lines, orderDiscountCents, totalCents: subtotal - orderDiscountCents };
}
