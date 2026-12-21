import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Zahlungsanbieter-Abstraktion (PAY-002). Kartendaten berühren BOHO OS nie (PAY-001):
 * Methoden arbeiten ausschließlich mit Beträgen in Cent, Referenzen und Status.
 * Ein echter Anbieter wird nach Q-PAY-01 angebunden (DEC-066); bis dahin gibt es nur den Simulator.
 */
export type ProviderStatus = 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'CANCELLED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';

export interface CreatePaymentInput {
  /** Idempotenzschlüssel; gleiche Anfrage ⇒ gleiches Ergebnis (PAY-006). */
  idempotencyKey: string;
  amountCents: number;
  currency: 'EUR';
  /** eigene Referenz (z. B. Bestellnummer), erscheint beim Anbieter */
  reference: string;
  /** Terminal am Tisch/an der Kasse (PAY-014); ohne Terminal: sofortige Zahlung (z. B. Hosted Checkout, Phase 4) */
  terminalId?: string;
  /** vorgeschlagenes Trinkgeld; Terminals mit Trinkgeld-Abfrage können es ändern (PAY-010) */
  tipCents?: number;
}

export interface PaymentResult {
  providerPaymentId: string;
  status: ProviderStatus;
  amountCents: number;
  refundedCents: number;
  /** am Terminal bestätigtes Trinkgeld; null = vom Anbieter nicht gemeldet */
  tipCents: number | null;
  /** Belegnummer des Terminals (keine Kartendaten) */
  terminalReference: string | null;
  /** Ablehnungs-/Fehlercode des Anbieters, normalisiert */
  failureCode: string | null;
}

export interface RefundResult {
  providerRefundId: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  amountCents: number;
  payment: PaymentResult;
}

export interface ProviderTransaction {
  providerPaymentId: string;
  reference: string;
  idempotencyKey: string;
  status: ProviderStatus;
  amountCents: number;
  tipCents: number;
  refundedCents: number;
  createdAt: string;
}

export interface ProviderCapabilities {
  tipOnTerminal: boolean;
  offlineAuthorization: boolean;
  preauthorization: boolean;
  partialRefund: boolean;
}

export interface WebhookEvent {
  eventId: string;
  providerPaymentId: string;
  status: ProviderStatus;
  /** Laufende Nummer beim Anbieter, um vertauschte Zustellung zu erkennen (PAY-008). */
  sequence: number;
  amountCents: number;
  tipCents: number | null;
  terminalReference: string | null;
  failureCode: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  getCapabilities(): ProviderCapabilities;
  /** Prüft die Signatur; ohne gültige Signatur ⇒ null (SEC-015). */
  verifyWebhook(rawBody: string, signature: string): WebhookEvent | null;
  createPayment(input: CreatePaymentInput): Promise<PaymentResult>;
  getPaymentStatus(providerPaymentId: string): Promise<PaymentResult>;
  /** Zahlung über den Idempotenzschlüssel finden (Antwort verloren, PAY-007); null = beim Anbieter unbekannt */
  findPayment(idempotencyKey: string): Promise<PaymentResult | null>;
  cancelPayment(providerPaymentId: string): Promise<PaymentResult>;
  refundPayment(providerPaymentId: string, amountCents: number, idempotencyKey: string): Promise<RefundResult>;
  capturePayment(providerPaymentId: string, amountCents?: number): Promise<PaymentResult>;
  createPreauthorization(input: CreatePaymentInput): Promise<PaymentResult>;
  releasePreauthorization(providerPaymentId: string): Promise<PaymentResult>;
  /** Transaktionen im Zeitraum für den Tagesabgleich (PAY-012) */
  listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]>;
}

export type PaymentErrorCode = 'INVALID_AMOUNT' | 'NOT_FOUND' | 'INVALID_STATE' | 'DECLINED' | 'TIMEOUT' | 'UNAVAILABLE';
export class PaymentError extends Error {
  constructor(public readonly code: PaymentErrorCode) {
    super(code);
    this.name = 'PaymentError';
  }
}

/** Anbieterstatus → Status in BOHO OS (PAY-005). Eine Vorautorisierung ist noch keine Zahlung. */
export function toPaymentStatus(s: ProviderStatus): 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED' {
  switch (s) {
    case 'PENDING':
    case 'AUTHORIZED':
      return 'PENDING';
    case 'CAPTURED':
      return 'SUCCEEDED';
    default:
      return s;
  }
}

export interface SimulatorOptions {
  /** Beträge, die abgelehnt werden (Testszenarien). */
  declineAmounts?: number[];
  /**
   * Testbeträge nach Centbetrag, wie Testkarten echter Anbieter (nur Simulator):
   * x,13 € abgelehnt · x,14 € Antwort geht einmal verloren · x,15 € Terminal antwortet nie (bis Abbruch).
   */
  testAmountRules?: boolean;
  /** Künstliche Verzögerung in ms (Szenario „Anbieter antwortet verspätet“). */
  delayMs?: number;
  /**
   * Szenario „Zahlung erfolgreich, Antwort geht verloren“: Die Zahlung wird ausgeführt,
   * der Aufruf wirft aber TIMEOUT. Wiederholung mit gleichem Idempotenzschlüssel liefert das Ergebnis.
   */
  loseResponseOnce?: boolean;
  /** Terminal: so lange nach dem Start „wartet“, danach Ergebnis (Karte vorgehalten). Standard 0. */
  terminalApproveAfterMs?: number;
  /** Trinkgeld, das der Gast am Terminal zusätzlich gibt (Szenario PAY-010) */
  terminalTipCents?: number;
  /** Geheimnis zum Signieren simulierter Webhooks. */
  webhookSecret?: string;
  now?: () => number;
}

interface SimPayment {
  result: PaymentResult;
  reference: string;
  idempotencyKey: string;
  createdAt: number;
  authorizedOnly: boolean;
  /** Terminalzahlung: Ergebnis ab diesem Zeitpunkt; null = nie (Abbruch nötig) */
  settlesAt: number | null;
  outcome: 'CAPTURED' | 'FAILED';
  tipCents: number;
}

/** Deterministischer Simulator für Tests und lokale Entwicklung (PAY-003); nie in Produktion (PAY-023). */
export class SimulatedPaymentProvider implements PaymentProvider {
  readonly name = 'simulator';
  private webhookSeq = 0;
  private readonly payments = new Map<string, SimPayment>();
  private readonly byIdempotency = new Map<string, string>();
  private readonly refunds = new Map<string, RefundResult>();
  private readonly lostOnce = new Set<string>();
  private counter = 0;
  private refundCounter = 0;
  private loseNext: boolean;

  constructor(private readonly options: SimulatorOptions = {}) {
    this.loseNext = options.loseResponseOnce ?? false;
  }

  getCapabilities(): ProviderCapabilities {
    return { tipOnTerminal: true, offlineAuthorization: false, preauthorization: true, partialRefund: true };
  }

  /** Erzeugt einen signierten Webhook für den aktuellen Zustand (Testhilfe). */
  buildWebhook(providerPaymentId: string): { rawBody: string; signature: string; event: WebhookEvent } {
    const r = this.snapshot(providerPaymentId);
    const event: WebhookEvent = {
      eventId: `evt_${++this.webhookSeq}`, providerPaymentId, status: r.status, sequence: this.webhookSeq,
      amountCents: r.amountCents, tipCents: r.tipCents, terminalReference: r.terminalReference, failureCode: r.failureCode,
    };
    const rawBody = JSON.stringify(event);
    return { rawBody, signature: this.sign(rawBody), event };
  }

  sign(rawBody: string): string {
    return createHmac('sha256', this.options.webhookSecret ?? 'simulator-webhook-secret').update(rawBody).digest('hex');
  }

  verifyWebhook(rawBody: string, signature: string): WebhookEvent | null {
    const a = Buffer.from(this.sign(rawBody));
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const e = JSON.parse(rawBody) as WebhookEvent;
      return typeof e.eventId === 'string' && typeof e.providerPaymentId === 'string' && typeof e.status === 'string' ? e : null;
    } catch {
      return null;
    }
  }

  /** Testhilfe: Terminal-Ergebnis sofort festlegen (Karte vorgehalten / abgelehnt) */
  completeTerminal(providerPaymentId: string, outcome: 'CAPTURED' | 'FAILED' = 'CAPTURED'): void {
    const p = this.get(providerPaymentId);
    if (p.result.status !== 'PENDING') throw new PaymentError('INVALID_STATE');
    p.outcome = outcome;
    p.settlesAt = this.now();
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private async wait(): Promise<void> {
    if (this.options.delayMs) await new Promise((r) => setTimeout(r, this.options.delayMs));
  }

  private get(id: string): SimPayment {
    const p = this.payments.get(id);
    if (!p) throw new PaymentError('NOT_FOUND');
    // Terminal: Ergebnis, sobald die Karte „vorgehalten“ wurde
    if (p.result.status === 'PENDING' && p.settlesAt !== null && this.now() >= p.settlesAt) {
      p.result.status = p.outcome;
      if (p.outcome === 'CAPTURED') {
        p.result.tipCents = p.tipCents;
        p.result.terminalReference = `SIM-${p.result.providerPaymentId.slice(4).padStart(6, '0')}`;
      } else p.result.failureCode = 'DECLINED';
    }
    return p;
  }

  private snapshot(id: string): PaymentResult {
    return { ...this.get(id).result };
  }

  private rule(amountCents: number): 'DECLINE' | 'LOSE' | 'HANG' | null {
    if (this.options.declineAmounts?.includes(amountCents)) return 'DECLINE';
    if (!this.options.testAmountRules) return null;
    const cents = amountCents % 100;
    return cents === 13 ? 'DECLINE' : cents === 14 ? 'LOSE' : cents === 15 ? 'HANG' : null;
  }

  private async start(input: CreatePaymentInput, authorizedOnly: boolean): Promise<PaymentResult> {
    await this.wait();
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new PaymentError('INVALID_AMOUNT');
    const existing = this.byIdempotency.get(input.idempotencyKey);
    if (existing) return this.snapshot(existing);
    const id = `sim_${++this.counter}`;
    const rule = this.rule(input.amountCents);
    const terminal = Boolean(input.terminalId) && !authorizedOnly;
    const declined = rule === 'DECLINE';
    const tip = (input.tipCents ?? 0) + (this.options.terminalTipCents ?? 0);
    const result: PaymentResult = {
      providerPaymentId: id,
      status: terminal ? 'PENDING' : declined ? 'FAILED' : authorizedOnly ? 'AUTHORIZED' : 'CAPTURED',
      amountCents: input.amountCents,
      refundedCents: 0,
      tipCents: terminal ? null : declined ? null : tip,
      terminalReference: null,
      failureCode: !terminal && declined ? 'DECLINED' : null,
    };
    this.payments.set(id, {
      result, reference: input.reference, idempotencyKey: input.idempotencyKey, createdAt: this.now(), authorizedOnly,
      settlesAt: terminal ? (rule === 'HANG' ? null : this.now() + (this.options.terminalApproveAfterMs ?? 0)) : null,
      outcome: declined ? 'FAILED' : 'CAPTURED', tipCents: tip,
    });
    this.byIdempotency.set(input.idempotencyKey, id);
    if (this.loseNext || (rule === 'LOSE' && !this.lostOnce.has(input.idempotencyKey))) {
      this.loseNext = false;
      this.lostOnce.add(input.idempotencyKey);
      throw new PaymentError('TIMEOUT');
    }
    return this.snapshot(id);
  }

  createPayment(input: CreatePaymentInput) {
    return this.start(input, false);
  }

  createPreauthorization(input: CreatePaymentInput) {
    return this.start(input, true);
  }

  async getPaymentStatus(id: string) {
    await this.wait();
    return this.snapshot(id);
  }

  async findPayment(idempotencyKey: string) {
    await this.wait();
    const id = this.byIdempotency.get(idempotencyKey);
    return id ? this.snapshot(id) : null;
  }

  async cancelPayment(id: string) {
    await this.wait();
    const p = this.get(id);
    if (p.result.status !== 'AUTHORIZED' && p.result.status !== 'PENDING') throw new PaymentError('INVALID_STATE');
    p.result.status = 'CANCELLED';
    p.result.failureCode = 'CANCELLED';
    return this.snapshot(id);
  }

  releasePreauthorization(id: string) {
    return this.cancelPayment(id);
  }

  async capturePayment(id: string, amountCents?: number) {
    await this.wait();
    const p = this.get(id);
    if (p.result.status !== 'AUTHORIZED') throw new PaymentError('INVALID_STATE');
    const amount = amountCents ?? p.result.amountCents;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > p.result.amountCents) throw new PaymentError('INVALID_AMOUNT');
    p.result.amountCents = amount;
    p.result.status = 'CAPTURED';
    return this.snapshot(id);
  }

  async refundPayment(id: string, amountCents: number, idempotencyKey: string): Promise<RefundResult> {
    await this.wait();
    const done = this.refunds.get(idempotencyKey);
    if (done) return { ...done, payment: this.snapshot(id) };
    const p = this.get(id);
    if (p.result.status !== 'CAPTURED' && p.result.status !== 'PARTIALLY_REFUNDED') throw new PaymentError('INVALID_STATE');
    const max = p.result.amountCents + (p.result.tipCents ?? 0);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || p.result.refundedCents + amountCents > max) throw new PaymentError('INVALID_AMOUNT');
    p.result.refundedCents += amountCents;
    p.result.status = p.result.refundedCents === max ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    const r: RefundResult = { providerRefundId: `simr_${++this.refundCounter}`, status: 'SUCCEEDED', amountCents, payment: this.snapshot(id) };
    this.refunds.set(idempotencyKey, r);
    return r;
  }

  async listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]> {
    await this.wait();
    const out: ProviderTransaction[] = [];
    for (const id of this.payments.keys()) {
      const p = this.get(id);
      if (p.createdAt < from.getTime() || p.createdAt >= to.getTime()) continue;
      out.push({
        providerPaymentId: id, reference: p.reference, idempotencyKey: p.idempotencyKey, status: p.result.status, amountCents: p.result.amountCents,
        tipCents: p.result.tipCents ?? 0, refundedCents: p.result.refundedCents, createdAt: new Date(p.createdAt).toISOString(),
      });
    }
    return out;
  }
}

/**
 * Speichert Anfragen/Antworten des Anbieters nur redigiert (PAY-024): nur bekannte, unkritische Felder;
 * alles andere (auch unbekannte Felder eines künftigen Anbieters) fällt weg.
 */
const KEEP = new Set(['providerPaymentId', 'providerRefundId', 'status', 'amountCents', 'refundedCents', 'tipCents', 'terminalReference', 'failureCode', 'eventId', 'sequence', 'reference', 'currency']);
export function redactProviderPayload(value: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof value !== 'object' || value === null) return out;
  for (const [k, v] of Object.entries(value)) {
    if (!KEEP.has(k)) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 100);
  }
  return out;
}
