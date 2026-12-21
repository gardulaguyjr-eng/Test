/**
 * Gutschein-Ledger (VOU-005…010, VOU-015, VOU-018).
 *
 * Der Wert eines Gutscheins ist ausschließlich die Summe seiner Buchungen; es gibt keinen
 * überschreibbaren Saldo. Jede Änderung ist eine neue Buchung mit eigenem Idempotenzschlüssel.
 * Status und Gültigkeit werden aus den Buchungen abgeleitet.
 *
 * Buchungsarten und Vorzeichen:
 *   ISSUE / IMPORT (+, mit Gültigkeit) · REDEEM (−) · REVERSE_REDEEM (+, hebt eine Einlösung auf)
 *   EXTEND (0, neue Gültigkeit) · CANCEL (−Restwert) · REFUND (−) · EXPIRE (−Restwert)
 *   BLOCK / UNBLOCK (0)
 */
export const VOUCHER_ENTRY_TYPES = ['ISSUE', 'IMPORT', 'REDEEM', 'REVERSE_REDEEM', 'EXTEND', 'CANCEL', 'REFUND', 'EXPIRE', 'BLOCK', 'UNBLOCK'] as const;
export type VoucherEntryType = (typeof VOUCHER_ENTRY_TYPES)[number];
export type VoucherStatus = 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'CANCELLED' | 'BLOCKED' | 'PENDING';

export interface VoucherEntry {
  type: VoucherEntryType;
  amountCents: number;
  /** UTC-Zeitpunkt */
  at: string;
  /** neue Gültigkeit (YYYY-MM-DD, einschließlich) bei ISSUE, IMPORT, EXTEND */
  validUntil?: string | null;
  idempotencyKey: string;
  /** bei REVERSE_REDEEM: Schlüssel der aufgehobenen Einlösung */
  reverses?: string | null;
}

export type VoucherErrorCode =
  | 'VOUCHER_NOT_ACTIVE'
  | 'VOUCHER_EXPIRED'
  | 'VOUCHER_BLOCKED'
  | 'VOUCHER_CANCELLED'
  | 'VOUCHER_INSUFFICIENT'
  | 'VOUCHER_USED'
  | 'VOUCHER_AMOUNT_INVALID'
  | 'VOUCHER_VALIDITY_INVALID'
  | 'VOUCHER_REFUND_NOT_ALLOWED'
  | 'VOUCHER_IDEMPOTENCY_MISMATCH'
  | 'VOUCHER_REDEMPTION_NOT_FOUND';

export class VoucherError extends Error {
  constructor(
    readonly code: VoucherErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'VoucherError';
  }
}
const fail = (code: VoucherErrorCode, details?: Record<string, unknown>): never => {
  throw new VoucherError(code, details);
};

export interface VoucherView {
  balanceCents: number;
  /** ursprünglicher Wert (Ausgabe bzw. Import) */
  initialCents: number;
  redeemedCents: number;
  validUntil: string | null;
  status: VoucherStatus;
}

const isCredit = (t: VoucherEntryType) => t === 'ISSUE' || t === 'IMPORT';

/** Saldo und Status zu einem Geschäftstag (YYYY-MM-DD); nur Buchungen bis `asOf` (UTC) zählen */
export function voucherView(entries: readonly VoucherEntry[], today: string, asOf?: string): VoucherView {
  const list = asOf ? entries.filter((e) => e.at <= asOf) : entries;
  let balance = 0;
  let initial = 0;
  let redeemed = 0;
  let validUntil: string | null = null;
  let blocked = false;
  let cancelled = false;
  let expired = false;
  for (const e of list) {
    balance += e.amountCents;
    if (isCredit(e.type)) initial += e.amountCents;
    if (e.type === 'REDEEM') redeemed -= e.amountCents;
    if (e.type === 'REVERSE_REDEEM') redeemed -= e.amountCents;
    if (e.validUntil) validUntil = e.validUntil;
    if (e.type === 'BLOCK') blocked = true;
    if (e.type === 'UNBLOCK') blocked = false;
    if (e.type === 'CANCEL') cancelled = true;
    if (e.type === 'EXPIRE') expired = true;
  }
  let status: VoucherStatus;
  if (!list.some((e) => isCredit(e.type))) status = 'PENDING';
  else if (cancelled) status = 'CANCELLED';
  else if (blocked) status = 'BLOCKED';
  else if (expired || (validUntil !== null && validUntil < today)) status = 'EXPIRED';
  else if (balance === 0) status = 'REDEEMED';
  else status = 'ACTIVE';
  return { balanceCents: balance, initialCents: initial, redeemedCents: redeemed, validUntil, status };
}

/** Idempotenz: dieselbe Buchung erneut ⇒ bestehende Buchung; anderer Inhalt ⇒ Fehler (VOU-018) */
function existing(entries: readonly VoucherEntry[], key: string, type: VoucherEntryType, amountCents: number, validUntil?: string): VoucherEntry | null {
  const e = entries.find((x) => x.idempotencyKey === key);
  if (!e) return null;
  if (e.type !== type || e.amountCents !== amountCents || (validUntil !== undefined && e.validUntil !== validUntil)) fail('VOUCHER_IDEMPOTENCY_MISMATCH', { idempotencyKey: key });
  return e;
}

function requireUsable(v: VoucherView): void {
  if (v.status === 'CANCELLED') fail('VOUCHER_CANCELLED');
  if (v.status === 'BLOCKED') fail('VOUCHER_BLOCKED');
  if (v.status === 'EXPIRED') fail('VOUCHER_EXPIRED', { validUntil: v.validUntil });
  if (v.status === 'PENDING') fail('VOUCHER_NOT_ACTIVE');
}

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

export interface PlanResult {
  entry: VoucherEntry;
  /** false: Buchung existierte bereits (Wiederholung) */
  created: boolean;
}

/** Ausgabe nach bezahltem Verkauf oder Import mit Restwert und Gültigkeit */
export function planIssue(entries: readonly VoucherEntry[], o: { type: 'ISSUE' | 'IMPORT'; amountCents: number; validUntil: string; at: string; idempotencyKey: string }): PlanResult {
  const again = existing(entries, o.idempotencyKey, o.type, o.amountCents);
  if (again) return { entry: again, created: false };
  if (!positive(o.amountCents)) fail('VOUCHER_AMOUNT_INVALID');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.validUntil)) fail('VOUCHER_VALIDITY_INVALID');
  if (entries.some((e) => isCredit(e.type))) fail('VOUCHER_USED', { reason: 'already_issued' });
  return { entry: { type: o.type, amountCents: o.amountCents, at: o.at, validUntil: o.validUntil, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Teil- oder Volleinlösung (VOU-007); idempotent über den Zahlungsschlüssel (VOU-018, Szenario 10) */
export function planRedeem(entries: readonly VoucherEntry[], o: { amountCents: number; today: string; at: string; idempotencyKey: string }): PlanResult {
  const again = existing(entries, o.idempotencyKey, 'REDEEM', -o.amountCents);
  if (again) return { entry: again, created: false };
  if (!positive(o.amountCents)) fail('VOUCHER_AMOUNT_INVALID');
  const v = voucherView(entries, o.today);
  if (v.status === 'REDEEMED') fail('VOUCHER_INSUFFICIENT', { balanceCents: 0 });
  requireUsable(v);
  if (o.amountCents > v.balanceCents) fail('VOUCHER_INSUFFICIENT', { balanceCents: v.balanceCents });
  return { entry: { type: 'REDEEM', amountCents: -o.amountCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Einlösung aufheben (Zahlung storniert, Gutschrift auf Gutschein); auch nach Ablauf zulässig */
export function planReverseRedeem(entries: readonly VoucherEntry[], o: { redemptionKey: string; at: string; idempotencyKey: string }): PlanResult {
  const r = entries.find((e) => e.idempotencyKey === o.redemptionKey && e.type === 'REDEEM') ?? fail('VOUCHER_REDEMPTION_NOT_FOUND');
  const again = existing(entries, o.idempotencyKey, 'REVERSE_REDEEM', -r.amountCents);
  if (again) return { entry: again, created: false };
  if (entries.some((e) => e.type === 'REVERSE_REDEEM' && e.reverses === o.redemptionKey)) fail('VOUCHER_USED', { reason: 'already_reversed' });
  return { entry: { type: 'REVERSE_REDEEM', amountCents: -r.amountCents, at: o.at, idempotencyKey: o.idempotencyKey, reverses: o.redemptionKey }, created: true };
}

/** Verlängerung (VOU-009): nur nach vorn, nicht für stornierte Gutscheine */
export function planExtend(entries: readonly VoucherEntry[], o: { validUntil: string; today: string; at: string; idempotencyKey: string }): PlanResult {
  const again = existing(entries, o.idempotencyKey, 'EXTEND', 0, o.validUntil);
  if (again) return { entry: again, created: false };
  const v = voucherView(entries, o.today);
  if (v.status === 'CANCELLED') fail('VOUCHER_CANCELLED');
  if (v.status === 'PENDING') fail('VOUCHER_NOT_ACTIVE');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.validUntil) || (v.validUntil !== null && o.validUntil <= v.validUntil) || o.validUntil < o.today) fail('VOUCHER_VALIDITY_INVALID', { validUntil: v.validUntil });
  if (entries.some((e) => e.type === 'EXPIRE')) fail('VOUCHER_EXPIRED', { reason: 'expiry_booked' });
  return { entry: { type: 'EXTEND', amountCents: 0, at: o.at, validUntil: o.validUntil, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Storno (VOU-008): nur unbenutzt; bucht den ganzen Restwert aus */
export function planCancel(entries: readonly VoucherEntry[], o: { today: string; at: string; idempotencyKey: string }): PlanResult {
  const v = voucherView(entries, o.today);
  const prior = entries.find((e) => e.idempotencyKey === o.idempotencyKey);
  if (prior) return { entry: existing(entries, o.idempotencyKey, 'CANCEL', prior.amountCents)!, created: false };
  if (v.status === 'CANCELLED') fail('VOUCHER_CANCELLED');
  if (v.status === 'PENDING') fail('VOUCHER_NOT_ACTIVE');
  if (v.redeemedCents > 0 || entries.some((e) => e.type === 'REFUND' || e.type === 'EXPIRE')) fail('VOUCHER_USED', { redeemedCents: v.redeemedCents });
  return { entry: { type: 'CANCEL', amountCents: -v.balanceCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Erstattung des Restwerts (VOU-010) nur, wenn die Regel es erlaubt (Q-LEG-09; Standard: nein) */
export function planRefund(entries: readonly VoucherEntry[], o: { amountCents: number; allowed: boolean; today: string; at: string; idempotencyKey: string }): PlanResult {
  const again = existing(entries, o.idempotencyKey, 'REFUND', -o.amountCents);
  if (again) return { entry: again, created: false };
  if (!o.allowed) fail('VOUCHER_REFUND_NOT_ALLOWED');
  if (!positive(o.amountCents)) fail('VOUCHER_AMOUNT_INVALID');
  const v = voucherView(entries, o.today);
  if (v.status === 'CANCELLED') fail('VOUCHER_CANCELLED');
  if (v.status === 'PENDING') fail('VOUCHER_NOT_ACTIVE');
  if (o.amountCents > v.balanceCents) fail('VOUCHER_INSUFFICIENT', { balanceCents: v.balanceCents });
  return { entry: { type: 'REFUND', amountCents: -o.amountCents, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Sperren und Entsperren (Missbrauchsverdacht); Wert bleibt unverändert */
export function planBlock(entries: readonly VoucherEntry[], o: { block: boolean; today: string; at: string; idempotencyKey: string }): PlanResult {
  const type = o.block ? 'BLOCK' : 'UNBLOCK';
  const again = existing(entries, o.idempotencyKey, type, 0);
  if (again) return { entry: again, created: false };
  const v = voucherView(entries, o.today);
  if (v.status === 'CANCELLED') fail('VOUCHER_CANCELLED');
  if (v.status === 'PENDING') fail('VOUCHER_NOT_ACTIVE');
  if (o.block === (v.status === 'BLOCKED')) fail('VOUCHER_NOT_ACTIVE', { status: v.status });
  return { entry: { type, amountCents: 0, at: o.at, idempotencyKey: o.idempotencyKey }, created: true };
}

/** Gültigkeitsende aus Verkaufstag und Laufzeit in Monaten (Ende des Monatstags, VOU-005) */
export function voucherValidUntil(saleDate: string, months: number): string {
  const [y, m, d] = saleDate.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${String(tm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export interface LiabilityRow {
  status: VoucherStatus;
  count: number;
  balanceCents: number;
}

/**
 * Gutscheinverbindlichkeit zum Stichtag (VOU-015): offener Wert aller Gutscheine aus den
 * Buchungen bis zum Stichtag. Abgelaufene, noch nicht ausgebuchte Restwerte werden getrennt
 * ausgewiesen (Behandlung nach Ablauf: Q-LEG-09). Reproduzierbar, unabhängig von der Reihenfolge.
 */
export function voucherLiability(vouchers: readonly (readonly VoucherEntry[])[], asOfDate: string, asOfInstant: string) {
  const rows = new Map<VoucherStatus, LiabilityRow>();
  for (const entries of vouchers) {
    const v = voucherView(entries, asOfDate, asOfInstant);
    if (v.status === 'PENDING') continue;
    const row = rows.get(v.status) ?? { status: v.status, count: 0, balanceCents: 0 };
    row.count++;
    row.balanceCents += v.balanceCents;
    rows.set(v.status, row);
  }
  const order: VoucherStatus[] = ['ACTIVE', 'BLOCKED', 'EXPIRED', 'REDEEMED', 'CANCELLED'];
  const list = order.flatMap((s) => (rows.has(s) ? [rows.get(s)!] : []));
  const open = list.filter((r) => r.status === 'ACTIVE' || r.status === 'BLOCKED').reduce((s, r) => s + r.balanceCents, 0);
  const expired = rows.get('EXPIRED')?.balanceCents ?? 0;
  return { asOfDate, openCents: open, expiredUnbookedCents: expired, rows: list };
}
