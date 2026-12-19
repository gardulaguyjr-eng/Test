/**
 * Benachrichtigungs-Abstraktion (NOT-001). Texte kommen aus versionierten Vorlagen
 * (ab Phase 4); in Phase 1 dient sie nur dem Passwort-Reset und Tests.
 */
export type Channel = 'email' | 'sms';

export interface OutgoingMessage {
  channel: Channel;
  to: string;
  templateKey: string;
  locale: string;
  variables: Record<string, string>;
  idempotencyKey: string;
}

export interface NotificationProvider {
  readonly name: string;
  send(message: OutgoingMessage): Promise<{ providerMessageId: string }>;
}

/** Speichert Nachrichten im Speicher (Tests, lokale Entwicklung). Versendet nichts. */
export class InMemoryNotificationProvider implements NotificationProvider {
  readonly name = 'memory';
  readonly sent: OutgoingMessage[] = [];
  private readonly seen = new Map<string, string>();

  send(message: OutgoingMessage): Promise<{ providerMessageId: string }> {
    const existing = this.seen.get(message.idempotencyKey);
    if (existing) return Promise.resolve({ providerMessageId: existing });
    const id = `mem_${this.sent.length + 1}`;
    this.sent.push(message);
    this.seen.set(message.idempotencyKey, id);
    return Promise.resolve({ providerMessageId: id });
  }

  clear(): void {
    this.sent.length = 0;
    this.seen.clear();
  }
}
