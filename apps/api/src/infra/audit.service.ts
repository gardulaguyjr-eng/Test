import { Injectable } from '@nestjs/common';
import { appendAudit, type AuditEntryInput, type Tx } from '@boho/database';
import { actorOf, type RequestContext } from '../common/context.js';

/** Schreibt Audit-Einträge in der Transaktion der Aktion (AUD-009). */
@Injectable()
export class AuditService {
  write(tx: Tx, entry: AuditEntryInput) {
    return appendAudit(tx, entry);
  }

  /** Eintrag mit Akteur, Gerät, Standort, IP und Korrelations-ID aus dem Anfragekontext. */
  fromContext(
    tx: Tx,
    ctx: RequestContext,
    tenantId: string | null,
    entry: Omit<AuditEntryInput, 'tenantId' | 'correlationId'>,
  ) {
    return appendAudit(tx, { ...actorOf(ctx), ...entry, tenantId });
  }
}
