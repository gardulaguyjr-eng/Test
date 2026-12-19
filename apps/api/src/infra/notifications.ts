import { Logger } from '@nestjs/common';
import type { NotificationProvider, OutgoingMessage } from '@boho/integrations';
import { maskEmail } from '../logger.js';

export const NOTIFICATION_PROVIDER = Symbol('NOTIFICATION_PROVIDER');

/**
 * Entwicklungs-Provider: versendet nichts, protokolliert nur Vorlage und maskierten Empfänger.
 * Ein echter E-Mail-Anbieter folgt mit Phase 4 (NOT-001, Entscheidung offen).
 */
export class LogNotificationProvider implements NotificationProvider {
  readonly name = 'log';
  private readonly logger = new Logger('Notifications');

  send(message: OutgoingMessage): Promise<{ providerMessageId: string }> {
    this.logger.log(`notification ${message.templateKey} (${message.channel}) -> ${maskEmail(message.to)}`);
    return Promise.resolve({ providerMessageId: `log-${message.idempotencyKey}` });
  }
}
