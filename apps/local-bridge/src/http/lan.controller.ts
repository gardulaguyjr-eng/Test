import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { type BridgeCore } from '../core/bridge.js';
import type { CardCoordinator } from '../core/card.js';
import { BridgeError } from '../core/errors.js';
import { commandBody, deviceTokenBody, idParams, pairBody, pinBody, soldOutBody, testPageBody, voucherRedeemBody, depositApplyBody, depositLookupBody } from './schemas.js';
import type { DepositCoordinator } from '../core/deposit.js';
import type { VoucherCoordinator } from '../core/voucher.js';

export const BRIDGE = Symbol('BRIDGE');
export const PAIRING = Symbol('PAIRING');
export const OPS = Symbol('OPS');
export const CARD = Symbol('CARD');
export const VOUCHER = Symbol('VOUCHER');
export const DEPOSIT = Symbol('DEPOSIT');
/** Betrieb (Modul 2.11): Selbstprüfung und Metriken */
export interface OpsHandler {
  ready(): boolean;
  metrics(): string;
  /** null = Metrik-Endpunkt abgeschaltet */
  metricsAuthorized(token: string | undefined): boolean | null;
}
/** Koppelt ein Gerät über die Cloud; liefert die neue Geräte-ID (Modul 2.10) */
export type PairingHandler = (body: z.output<typeof pairBody>) => Promise<{ deviceId: string; locationId: string }>;

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BridgeError(400, 'VALIDATION_FAILED', { issues: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
}
const bearer = (req: Request) => {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
};
const sessionHeader = (req: Request) => {
  const h = req.headers['x-boho-session'];
  return typeof h === 'string' ? h : undefined;
};

/**
 * LAN-Schnittstelle der Bridge (`/lan/v1`, OFF-023). Jeder Endpunkt außer `health` und `device/token`
 * verlangt ein Gerätetoken (SEC-003); Bestellaktionen zusätzlich eine PIN-Sitzung (AUTH-013).
 */
@Controller('lan/v1')
export class LanController {
  private pairAttempts: number[] = [];
  constructor(
    @Inject(BRIDGE) private readonly bridge: BridgeCore,
    @Inject(PAIRING) private readonly pairing: PairingHandler | null,
    @Inject(OPS) private readonly ops: OpsHandler | null,
    @Inject(CARD) private readonly card: CardCoordinator | null,
    @Inject(VOUCHER) private readonly voucher: VoucherCoordinator | null,
    @Inject(DEPOSIT) private readonly deposit: DepositCoordinator | null,
  ) {}

  /**
   * öffentlich, ohne Betriebsdaten: Erreichbarkeitsprüfung im LAN. Die Uhrzeit der Bridge dient den
   * Tablets zum Ausgleich ihrer Uhr bei der Gerätebehauptung (OFF-010, OFF-019).
   */
  @Get('health')
  health() {
    const provisioned = this.bridge.masterData !== null;
    // ready: Selbstprüfung bestanden; das Update-Skript wartet darauf (OPS-007)
    return { status: 'ok', provisioned, ready: this.ops ? this.ops.ready() : provisioned, serverTime: this.bridge.now().toISOString() };
  }

  /** Metriken im Prometheus-Format (MON-004…007); nur mit eigenem Metrik-Token, sonst nicht vorhanden */
  @Get('metrics')
  metrics(@Req() req: Request, @Res() res: Response) {
    const allowed = this.ops?.metricsAuthorized(bearer(req)) ?? null;
    if (allowed === null) throw new BridgeError(404, 'NOT_FOUND');
    if (!allowed) throw new BridgeError(401, 'UNAUTHENTICATED');
    res.type('text/plain; version=0.0.4').send(this.ops!.metrics());
  }

  @Post('device/token')
  @HttpCode(200)
  deviceToken(@Body() body: unknown) {
    const b = parse(deviceTokenBody, body);
    return this.bridge.deviceToken(b.deviceId, b.assertion);
  }

  @Get('staff')
  staff(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    return { items: this.bridge.staffList() };
  }

  @Post('session/pin')
  @HttpCode(200)
  pin(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const b = parse(pinBody, body);
    return this.bridge.pinLogin(deviceId, b.employeeId, b.pin);
  }

  @Post('session/logout')
  @HttpCode(204)
  logout(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    this.bridge.logout(sessionHeader(req));
  }

  /** Katalog ohne Geheimnisse für die Kassenoberfläche (Modul 2.10) */
  @Get('catalog')
  catalog(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    return this.bridge.catalogView();
  }

  /**
   * Koppeln eines Tablets über die Bridge (AUTH-010): Die Bridge reicht Kopplungscode und öffentlichen
   * Schlüssel an die Cloud weiter und lädt danach die Stammdaten neu, damit das Gerät sofort bekannt ist.
   * Ohne Cloud-Verbindung nicht möglich (503); höchstens 10 Versuche pro Minute (SEC-008).
   */
  @Post('device/pair')
  @HttpCode(200)
  async pair(@Body() body: unknown) {
    const b = parse(pairBody, body);
    if (!this.pairing) throw new BridgeError(503, 'CLOUD_UNAVAILABLE');
    const now = Date.now();
    this.pairAttempts = this.pairAttempts.filter((t) => now - t < 60_000);
    if (this.pairAttempts.length >= 10) throw new BridgeError(429, 'RATE_LIMITED');
    this.pairAttempts.push(now);
    return this.pairing(b);
  }

  @Get('state')
  state(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    return this.bridge.snapshot();
  }

  @Post('commands')
  @HttpCode(200)
  command(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(commandBody, body);
    return this.bridge.submitCommand(session, b.command, b.approval);
  }

  /** Kartenzahlung am Terminal abbrechen (Modul 3.5); Ergebnis kommt über das Journal */
  @Post('payments/:id/cancel')
  @HttpCode(202)
  async cancelCard(@Req() req: Request, @Param() params: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const { id } = parse(idParams, params);
    if (!this.card) throw new BridgeError(503, 'PAYMENT_OFFLINE');
    await this.card.cancel(session.employeeId, id);
    return { accepted: true };
  }

  /** Gutschein als Zahlung einlösen (Modul 3.6b, DEC-064: nur online) */
  @Post('payments/voucher')
  @HttpCode(200)
  async redeemVoucher(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(voucherRedeemBody, body);
    if (!this.voucher) throw new BridgeError(503, 'VOUCHER_OFFLINE');
    return this.voucher.redeem(session, b);
  }

  /** Anzahlung nachschlagen (Modul 3.7): Name und Guthaben zur Bestätigung */
  @Post('payments/deposit/lookup')
  @HttpCode(200)
  async lookupDeposit(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(depositLookupBody, body);
    if (!this.deposit) throw new BridgeError(503, 'DEPOSIT_OFFLINE');
    return this.deposit.lookup(session, b.reference);
  }

  /** Anzahlung als Zahlung verrechnen (Modul 3.7, DEC-064: nur online) */
  @Post('payments/deposit')
  @HttpCode(200)
  async applyDeposit(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(depositApplyBody, body);
    if (!this.deposit) throw new BridgeError(503, 'DEPOSIT_OFFLINE');
    return this.deposit.apply(session, b);
  }

  /** Beleg aus dem Archiv der Bridge (INV-009); Rechte und Tagesgrenze prüft die Bridge */
  @Get('invoices/:id')
  invoice(@Req() req: Request, @Param() params: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const { id } = parse(idParams, params);
    return this.bridge.invoice(session, id);
  }

  @Get('orders/:id/invoices')
  orderInvoices(@Req() req: Request, @Param() params: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const { id } = parse(idParams, params);
    return { items: this.bridge.invoicesOfOrder(session, id) };
  }

  @Get('printers')
  printers(@Req() req: Request) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    this.bridge.authenticateSession(deviceId, sessionHeader(req));
    return { items: this.bridge.printerStatus() };
  }

  @Post('printers/:id/test')
  @HttpCode(202)
  testPage(@Req() req: Request, @Param() params: unknown, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const { id } = parse(idParams, params);
    const { locale } = parse(testPageBody, body ?? {});
    return { jobId: this.bridge.printTestPage(session, id, locale) };
  }

  @Post('sold-out')
  @HttpCode(204)
  soldOut(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(soldOutBody, body);
    this.bridge.setSoldOut(session, b.productId, b.soldOut);
  }
}
