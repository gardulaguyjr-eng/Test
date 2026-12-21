BEGIN;

-- Phase 3, Modul 3.5: Kartenzahlung über den Zahlungsanbieter (PAY-002…008, PAY-012, PAY-014, PAY-024).
-- Additiv: neue Spalte cash_registers.terminalId (leer), neue Tabellen card_payment_attempts und
-- payment_webhook_events. Keine Daten werden geändert oder gelöscht.
-- AlterTable
ALTER TABLE "cash_registers" ADD COLUMN     "terminalId" TEXT;

-- CreateTable
CREATE TABLE "card_payment_attempts" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "parentPaymentId" UUID,
    "billId" UUID,
    "creditNoteId" UUID,
    "provider" TEXT NOT NULL,
    "providerPaymentId" TEXT,
    "terminalId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "tipCents" INTEGER,
    "status" TEXT NOT NULL,
    "terminalReference" TEXT,
    "failureCode" TEXT,
    "lastEventSequence" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastCheckedAt" TIMESTAMPTZ(3),

    CONSTRAINT "card_payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "providerPaymentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "card_payment_attempts_tenantId_locationId_createdAt_idx" ON "card_payment_attempts"("tenantId", "locationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "card_payment_attempts_tenantId_id_key" ON "card_payment_attempts"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "card_payment_attempts_tenantId_provider_providerPaymentId_key" ON "card_payment_attempts"("tenantId", "provider", "providerPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_events_tenantId_provider_eventId_key" ON "payment_webhook_events"("tenantId", "provider", "eventId");

-- AddForeignKey
ALTER TABLE "card_payment_attempts" ADD CONSTRAINT "card_payment_attempts_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "card_payment_attempts" ADD CONSTRAINT "card_payment_attempts_kind" CHECK ("kind" IN ('PAYMENT', 'REFUND'));
ALTER TABLE "card_payment_attempts" ADD CONSTRAINT "card_payment_attempts_status" CHECK ("status" IN ('CREATED','PENDING','UNKNOWN','SUCCEEDED','FAILED','CANCELLED','PARTIALLY_REFUNDED','REFUNDED'));
ALTER TABLE "card_payment_attempts" ADD CONSTRAINT "card_payment_attempts_amounts" CHECK ("amountCents" > 0 AND ("tipCents" IS NULL OR "tipCents" >= 0));
ALTER TABLE "card_payment_attempts" ADD CONSTRAINT "card_payment_attempts_parent" CHECK (("kind" = 'PAYMENT' AND "parentPaymentId" IS NULL AND "billId" IS NOT NULL) OR ("kind" = 'REFUND' AND "parentPaymentId" IS NOT NULL AND "creditNoteId" IS NOT NULL));
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_outcome" CHECK ("outcome" IN ('APPLIED', 'IGNORED', 'UNKNOWN_PAYMENT'));

-- Status nur vorwärts, feste Felder unveränderlich (PAY-005, PAY-008); Verlauf bleibt im Audit und in payment_status_changes
CREATE OR REPLACE FUNCTION boho_card_attempt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" <> OLD."id" OR NEW."tenantId" <> OLD."tenantId" OR NEW."locationId" <> OLD."locationId" OR NEW."kind" <> OLD."kind"
     OR NEW."parentPaymentId" IS DISTINCT FROM OLD."parentPaymentId" OR NEW."billId" IS DISTINCT FROM OLD."billId"
     OR NEW."creditNoteId" IS DISTINCT FROM OLD."creditNoteId" OR NEW."provider" <> OLD."provider" OR NEW."amountCents" <> OLD."amountCents"
     OR NEW."createdAt" <> OLD."createdAt" OR NEW."createdBy" <> OLD."createdBy"
     OR (OLD."providerPaymentId" IS NOT NULL AND NEW."providerPaymentId" IS DISTINCT FROM OLD."providerPaymentId") THEN
    RAISE EXCEPTION 'card_payment_attempts: immutable column changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" IN ('CREATED','PENDING','UNKNOWN') AND NEW."status" IN ('PENDING','UNKNOWN','SUCCEEDED','FAILED','CANCELLED'))
    OR (OLD."status" IN ('SUCCEEDED','PARTIALLY_REFUNDED') AND NEW."status" IN ('PARTIALLY_REFUNDED','REFUNDED'))) THEN
    RAISE EXCEPTION 'card_payment_attempts: status % -> % not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER card_payment_attempts_guard BEFORE UPDATE ON "card_payment_attempts" FOR EACH ROW EXECUTE FUNCTION boho_card_attempt_guard();
CREATE TRIGGER card_payment_attempts_no_delete BEFORE DELETE ON "card_payment_attempts" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER card_payment_attempts_no_truncate BEFORE TRUNCATE ON "card_payment_attempts" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER payment_webhook_events_append_only BEFORE UPDATE OR DELETE ON "payment_webhook_events" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER payment_webhook_events_no_truncate BEFORE TRUNCATE ON "payment_webhook_events" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();

-- Rechte (SEC-014): Versuche anlegen und Status fortschreiben, nie löschen; Webhooks nur anfügen
GRANT SELECT, INSERT ON "card_payment_attempts", "payment_webhook_events" TO boho_app;
GRANT UPDATE ("providerPaymentId", "terminalId", "tipCents", "status", "terminalReference", "failureCode", "lastEventSequence", "updatedAt", "lastCheckedAt") ON "card_payment_attempts" TO boho_app;
GRANT SELECT ON "card_payment_attempts", "payment_webhook_events" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['card_payment_attempts','payment_webhook_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
