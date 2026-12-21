import { createPrivateKey, type KeyObject } from 'node:crypto';
import { signDeviceAssertion } from '@boho/auth';
import {
  bridgeHeartbeatResponseSchema,
  cardAttemptDtoSchema,
  masterDataPullResponseSchema,
  pairDeviceResponseSchema,
  syncPushResponseSchema,
  syncVoucherRedemptionSchema, syncVoucherSaleSchema, syncDepositApplicationSchema, syncDepositLookupSchema,
  type MasterDataSnapshot,
} from '@boho/validation';
import type { z } from 'zod';

export type PushResponse = z.infer<typeof syncPushResponseSchema>;
export type HeartbeatResponse = z.infer<typeof bridgeHeartbeatResponseSchema>;
export type CardAttempt = z.infer<typeof cardAttemptDtoSchema>;
export interface CardPaymentBody {
  paymentId: string;
  billId: string;
  orderNumber: number;
  amountCents: number;
  tipCents: number;
  terminalId: string;
}
export interface PushBody {
  journal: { fromSeq: number; entries: { locationSeq: number; envelope: Record<string, unknown>; deviceIssuedAt: string; acceptedAt: string }[] } | null;
  audit: { fromSeq: number; entries: Record<string, unknown>[] } | null;
  soldOut: { productId: string; soldOut: boolean; changedAt: string; changedBy: string }[];
}
export interface HeartbeatBody {
  bridgeTime: string;
  appVersion: string | null;
  journalSeq: number;
  cloudAckedSeq: number;
  auditBacklog: number;
  masterDataVersion: number | null;
  printers: { printerId: string; state: 'OK' | 'ERROR' | 'UNKNOWN'; queued: number; failed: number; lastError: string | null }[];
}

/** Schnittstelle zur Cloud, im Test durch eine Nachbildung ersetzbar. */
export interface CloudApi {
  masterData(knownVersion: number | null): Promise<{ version: number; snapshot: MasterDataSnapshot | null }>;
  push(body: PushBody): Promise<PushResponse>;
  heartbeat(body: HeartbeatBody): Promise<HeartbeatResponse>;
}

/** Kartenzahlung über die Cloud (Modul 3.5); getrennt, damit Tests nur das Nötige nachbilden */
export interface CardCloudApi {
  cardPayment(body: CardPaymentBody): Promise<CardAttempt>;
  cardStatus(paymentId: string): Promise<CardAttempt>;
  cardCancel(paymentId: string): Promise<CardAttempt>;
  cardRefund(parentPaymentId: string, body: { refundId: string; creditNoteId: string; amountCents: number }): Promise<CardAttempt>;
}

export type VoucherRedemption = z.infer<typeof syncVoucherRedemptionSchema>;
export type VoucherIssued = z.infer<typeof syncVoucherSaleSchema>;
/** Gutscheine über die Cloud (Modul 3.6b, DEC-064: nur online) */
export type DepositApplication = z.infer<typeof syncDepositApplicationSchema>;
export type DepositLookup = z.infer<typeof syncDepositLookupSchema>;

export interface DepositCloudApi {
  depositLookup(reference: string): Promise<DepositLookup>;
  depositApply(body: { paymentId: string; billId: string; employeeId: string; reference: string; amountCents: number }): Promise<DepositApplication>;
  depositReverse(paymentId: string): Promise<DepositApplication>;
}

export interface VoucherCloudApi {
  voucherRedeem(body: { paymentId: string; billId: string; employeeId: string; code: string; amountCents: number }): Promise<VoucherRedemption>;
  voucherRedemption(paymentId: string): Promise<VoucherRedemption>;
  voucherIssue(body: { saleKey: string; invoiceId: string; lineId: string; employeeId: string; kind: 'FIXED' | 'OPEN'; amountCents: number }): Promise<VoucherIssued>;
  voucherReverse(paymentId: string): Promise<VoucherRedemption>;
}

/** Fehler der Cloud mit HTTP-Status; 401/403 deuten auf ein widerrufenes Gerät (AUTH-015). */
export class CloudError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`cloud ${status} ${code}`);
  }
}

export interface CloudClientOptions {
  /** Basis-URL der API, z. B. https://api.example.com/api/v1 (nur HTTPS außerhalb der Entwicklung) */
  baseUrl: string;
  deviceId: string;
  /** privater Ed25519-Schlüssel der Bridge (PKCS#8-PEM); verlässt das Gerät nie */
  privateKeyPem: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

/**
 * HTTP-Client der Bridge für den Abgleich (Modul 2.9). Meldet sich mit einer signierten
 * Gerätebehauptung an (AUTH-011) und hält das kurzlebige Gerätetoken nur im Speicher.
 * Antworten werden gegen dieselben Schemas geprüft wie in der API.
 */
export class CloudClient implements CloudApi, CardCloudApi, VoucherCloudApi, DepositCloudApi {
  private readonly key: KeyObject;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly opts: CloudClientOptions) {
    this.key = createPrivateKey(opts.privateKeyPem);
    if (this.key.asymmetricKeyType !== 'ed25519') throw new Error('Bridge-Schlüssel muss Ed25519 sein');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    this.now = opts.now ?? Date.now;
  }

  async masterData(knownVersion: number | null) {
    const q = knownVersion === null ? '' : `?knownVersion=${knownVersion}`;
    return masterDataPullResponseSchema.parse(await this.request('GET', `/sync/master-data${q}`));
  }
  async push(body: PushBody) {
    return syncPushResponseSchema.parse(await this.request('POST', '/sync/push', body));
  }
  async heartbeat(body: HeartbeatBody) {
    return bridgeHeartbeatResponseSchema.parse(await this.request('POST', '/sync/heartbeat', body));
  }

  async cardPayment(body: CardPaymentBody) {
    return cardAttemptDtoSchema.parse(await this.request('POST', '/sync/payments/card', body));
  }
  async cardStatus(paymentId: string) {
    return cardAttemptDtoSchema.parse(await this.request('GET', `/sync/payments/card/${encodeURIComponent(paymentId)}`));
  }
  async cardCancel(paymentId: string) {
    return cardAttemptDtoSchema.parse(await this.request('POST', `/sync/payments/card/${encodeURIComponent(paymentId)}/cancel`, {}));
  }
  async cardRefund(parentPaymentId: string, body: { refundId: string; creditNoteId: string; amountCents: number }) {
    return cardAttemptDtoSchema.parse(await this.request('POST', `/sync/payments/card/${encodeURIComponent(parentPaymentId)}/refunds`, body));
  }

  async voucherRedeem(body: { paymentId: string; billId: string; employeeId: string; code: string; amountCents: number }) {
    return syncVoucherRedemptionSchema.parse(await this.request('POST', '/sync/vouchers/redemptions', body));
  }
  async voucherIssue(body: { saleKey: string; invoiceId: string; lineId: string; employeeId: string; kind: 'FIXED' | 'OPEN'; amountCents: number }) {
    return syncVoucherSaleSchema.parse(await this.request('POST', '/sync/vouchers/sales', body));
  }
  async voucherRedemption(paymentId: string) {
    return syncVoucherRedemptionSchema.parse(await this.request('GET', `/sync/vouchers/redemptions/${encodeURIComponent(paymentId)}`));
  }
  async depositLookup(reference: string) {
    return syncDepositLookupSchema.parse(await this.request('POST', '/sync/deposits/lookup', { reference }));
  }
  async depositApply(body: { paymentId: string; billId: string; employeeId: string; reference: string; amountCents: number }) {
    return syncDepositApplicationSchema.parse(await this.request('POST', '/sync/deposits/applications', body));
  }
  async depositReverse(paymentId: string) {
    return syncDepositApplicationSchema.parse(await this.request('POST', `/sync/deposits/applications/${encodeURIComponent(paymentId)}/reverse`, {}));
  }
  async voucherReverse(paymentId: string) {
    return syncVoucherRedemptionSchema.parse(await this.request('POST', `/sync/vouchers/redemptions/${encodeURIComponent(paymentId)}/reverse`, {}));
  }

  /** Kopplung eines Tablets (öffentlicher Endpunkt der Cloud, ohne Gerätetoken; Modul 2.10) */
  async pairDevice(body: { code: string; publicKeyPem: string; appVersion?: string }) {
    return pairDeviceResponseSchema.parse(await this.raw('POST', '/devices/pair', body, null));
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.now()) return this.token.value;
    const assertion = await signDeviceAssertion(this.opts.deviceId, this.key);
    const r = (await this.raw('POST', '/devices/token', { deviceId: this.opts.deviceId, assertion }, null)) as { accessToken?: unknown; expiresIn?: unknown };
    if (typeof r.accessToken !== 'string' || typeof r.expiresIn !== 'number') throw new CloudError(502, 'INVALID_TOKEN_RESPONSE');
    this.token = { value: r.accessToken, expiresAt: this.now() + r.expiresIn * 1000 };
    return r.accessToken;
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    try {
      return await this.raw(method, path, body, await this.accessToken());
    } catch (e) {
      // abgelaufenes Token: einmal neu anmelden
      if (e instanceof CloudError && e.status === 401 && e.code !== 'DEVICE_REVOKED') {
        this.token = null;
        return this.raw(method, path, body, await this.accessToken());
      }
      throw e;
    }
  }

  private async raw(method: 'GET' | 'POST', path: string, body: unknown, token: string | null): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await this.fetchImpl(`${this.opts.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const code = (json as { error?: { code?: unknown } } | null)?.error?.code;
      throw new CloudError(res.status, typeof code === 'string' ? code : 'HTTP_ERROR');
    }
    return json;
  }
}
