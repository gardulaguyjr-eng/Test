import type { CommandEnvelope } from './commands.js';
import type { LocationState, DomainEvent } from './types.js';

/** Rechteprüfung, strukturell kompatibel mit `PermissionSet` aus `@boho/permissions` */
export interface Authorizer {
  has(key: string): boolean;
  constraintsFor(key: string): { maxDiscountBp?: number; maxAmountCents?: number; ownOnly?: boolean; withinMinutes?: number } | null;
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
  | 'APPROVAL_INSUFFICIENT'
  | 'ORDER_IN_BILLING'
  | 'ORDER_NOT_SETTLED'
  | 'BILL_EXISTS'
  | 'BILL_NOT_FOUND'
  | 'BILL_NOT_OPEN'
  | 'BILL_NOT_COVERED'
  | 'BILL_HAS_PAYMENTS'
  | 'PAYMENT_EXISTS'
  | 'PAYMENT_NOT_FOUND'
  | 'PAYMENT_NOT_ALLOWED'
  | 'INVOICE_EXISTS'
  | 'INVOICE_NOT_FOUND'
  | 'INVOICE_MISMATCH'
  | 'INVOICE_FIELDS_MISSING'
  | 'STAMP_MISSING'
  | 'CASH_SESSION_REQUIRED'
  | 'CASH_SESSION_OPEN'
  | 'CASH_SESSION_NOT_FOUND'
  | 'CASH_INSUFFICIENT'
  | 'CARD_TERMINAL_MISSING'
  | 'PAYMENT_IN_PROGRESS'
  | 'PAYMENT_STATUS_STALE';
export interface OrderError {
  code: OrderErrorCode;
  details?: Record<string, unknown>;
}
export type ApplyResult = { ok: true; state: LocationState; events: DomainEvent[] } | { ok: false; error: OrderError };

export class Reject extends Error {
  constructor(readonly error: OrderError) {
    super(error.code);
  }
}
export const reject = (code: OrderErrorCode, details?: Record<string, unknown>): never => {
  throw new Reject({ code, ...(details ? { details } : {}) });
};

export type Check = (c: NonNullable<ReturnType<Authorizer['constraintsFor']>>, who: 'actor' | 'approver') => boolean;
/**
 * Prüft eine Permission für den Mitarbeiter; reicht sie nicht, für die freigebende Person (POS-016).
 * Ergebnis: `approvedBy` gesetzt, wenn die Freigabe nötig war.
 */
export function authorize(ctx: ApplyContext, env: CommandEnvelope, key: string, check: Check = () => true): string | null {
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
export function requirePermission(ctx: ApplyContext, key: string) {
  if (!ctx.actor.has(key)) reject('FORBIDDEN', { permission: key });
}

