import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Zahlungsanbieter-Abstraktion (PAY-001). Kartendaten berühren BOHO OS nie (PAY-002):
 * Methoden arbeiten ausschließlich mit Beträgen in Cent, Referenzen und Status.
 * Echte Anbieter werden erst nach Entscheidung DEC-005 (Phase 3) angebunden.
 */
export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'CANCELLED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';

export interface CreatePaymentInput {
  /** Idempotenzschlüssel; gleiche Anfrage ⇒ gleiches Ergebnis (PAY-004). */
  idempotencyKey: string;
  amountCents: number;
  currency: 'EUR';
  reference: string;
  terminalId?: string;
}

export interface PaymentResult {
  providerPaymentId: string;
  status: PaymentStatus;
  amountCents: number;
  refundedCents: number;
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
  status: PaymentStatus;
  /** Laufende Nummer beim Anbieter, um vertauschte Zustellung zu erkennen (PAY-003). */
  sequence: number;
}

export interface PaymentProvider {
  readonly name: string;
  getCapabilities(): ProviderCapabilities;
  /** Prüft die Signatur; ohne gültige Signatur ⇒ null (SEC-015, ab Phase 3 produktiv). */
  verifyWebhook(rawBody: string, signature: string): WebhookEvent | null;
  createPayment(input: CreatePaymentInput): Promise<PaymentResult>;
  getPaymentStatus(providerPaymentId: string): Promise<PaymentResult>;
  cancelPayment(providerPaymentId: string): Promise<PaymentResult>;
  refundPayment(providerPaymentId: string, amountCents: number, idempotencyKey: string): Promise<PaymentResult>;
  capturePayment(providerPaymentId: string, amountCents?: number): Promise<PaymentResult>;
  createPreauthorization(input: CreatePaymentInput): Promise<PaymentResult>;
  releasePreauthorization(providerPaymentId: string): Promise<PaymentResult>;
}

export class PaymentError extends Error {
  constructor(public readonly code: 'INVALID_AMOUNT' | 'NOT_FOUND' | 'INVALID_STATE' | 'DECLINED' | 'TIMEOUT') {
    super(code);
    this.name = 'PaymentError';
  }
}

export interface SimulatorOptions {
  /** Beträge, die abgelehnt werden (Testszenarien). */
  declineAmounts?: number[];
  /** Künstliche Verzögerung in ms (Szenario „Anbieter antwortet verspätet“). */
  delayMs?: number;
  /**
   * Szenario „Zahlung erfolgreich, Antwort geht verloren“: Die Zahlung wird ausgeführt,
   * der Aufruf wirft aber TIMEOUT. Wiederholung mit gleichem Idempotenzschlüssel liefert das Ergebnis.
   */
  loseResponseOnce?: boolean;
  /** Geheimnis zum Signieren simulierter Webhooks. */
  webhookSecret?: string;
}

/** Deterministischer Simulator für Tests und lokale Entwicklung (PAY-003). */
export class SimulatedPaymentProvider implements PaymentProvider {
  readonly name = 'simulator';
  private loseNext: boolean;
  private webhookSeq = 0;
  private readonly payments = new Map<string, PaymentResult & { authorizedOnly: boolean }>();
  private readonly byIdempotency = new Map<string, string>();
  private counter = 0;

  constructor(private readonly options: SimulatorOptions = {}) {
    this.loseNext = options.loseResponseOnce ?? false;
  }

  getCapabilities(): ProviderCapabilities {
    return { tipOnTerminal: true, offlineAuthorization: false, preauthorization: true, partialRefund: true };
  }

  /** Erzeugt einen signierten Webhook für den aktuellen Zustand (Testhilfe). */
  buildWebhook(providerPaymentId: string): { rawBody: string; signature: string } {
    const p = this.get(providerPaymentId);
    const event: WebhookEvent = {
      eventId: `evt_${++this.webhookSeq}`,
      providerPaymentId,
      status: p.status,
      sequence: this.webhookSeq,
    };
    const rawBody = JSON.stringify(event);
    return { rawBody, signature: sign(rawBody, this.secret) };
  }

  verifyWebhook(rawBody: string, signature: string): WebhookEvent | null {
    const expected = sign(rawBody, this.secret);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      return JSON.parse(rawBody) as WebhookEvent;
    } catch {
      return null;
    }
  }

  private get secret(): string {
    return this.options.webhookSecret ?? 'simulator-webhook-secret';
  }

  private async wait(): Promise<void> {
    if (this.options.delayMs) await new Promise((r) => setTimeout(r, this.options.delayMs));
  }

  private get(id: string) {
    const p = this.payments.get(id);
    if (!p) throw new PaymentError('NOT_FOUND');
    return p;
  }

  private snapshot(id: string): PaymentResult {
    const { providerPaymentId, status, amountCents, refundedCents } = this.get(id);
    return { providerPaymentId, status, amountCents, refundedCents };
  }

  private async start(input: CreatePaymentInput, authorizedOnly: boolean): Promise<PaymentResult> {
    await this.wait();
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new PaymentError('INVALID_AMOUNT');
    const existing = this.byIdempotency.get(input.idempotencyKey);
    if (existing) return this.snapshot(existing);
    const id = `sim_${++this.counter}`;
    const declined = this.options.declineAmounts?.includes(input.amountCents) ?? false;
    this.payments.set(id, {
      providerPaymentId: id,
      status: declined ? 'FAILED' : authorizedOnly ? 'AUTHORIZED' : 'CAPTURED',
      amountCents: input.amountCents,
      refundedCents: 0,
      authorizedOnly,
    });
    this.byIdempotency.set(input.idempotencyKey, id);
    if (this.loseNext) {
      this.loseNext = false;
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

  async cancelPayment(id: string) {
    await this.wait();
    const p = this.get(id);
    if (p.status !== 'AUTHORIZED' && p.status !== 'PENDING') throw new PaymentError('INVALID_STATE');
    p.status = 'CANCELLED';
    return this.snapshot(id);
  }

  releasePreauthorization(id: string) {
    return this.cancelPayment(id);
  }

  async capturePayment(id: string, amountCents?: number) {
    await this.wait();
    const p = this.get(id);
    if (p.status !== 'AUTHORIZED') throw new PaymentError('INVALID_STATE');
    const amount = amountCents ?? p.amountCents;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > p.amountCents) throw new PaymentError('INVALID_AMOUNT');
    p.amountCents = amount;
    p.status = 'CAPTURED';
    return this.snapshot(id);
  }

  private readonly refundKeys = new Set<string>();

  async refundPayment(id: string, amountCents: number, idempotencyKey: string) {
    await this.wait();
    const p = this.get(id);
    if (this.refundKeys.has(idempotencyKey)) return this.snapshot(id);
    if (p.status !== 'CAPTURED' && p.status !== 'PARTIALLY_REFUNDED') throw new PaymentError('INVALID_STATE');
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || p.refundedCents + amountCents > p.amountCents) {
      throw new PaymentError('INVALID_AMOUNT');
    }
    this.refundKeys.add(idempotencyKey);
    p.refundedCents += amountCents;
    p.status = p.refundedCents === p.amountCents ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    return this.snapshot(id);
  }
}

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}
