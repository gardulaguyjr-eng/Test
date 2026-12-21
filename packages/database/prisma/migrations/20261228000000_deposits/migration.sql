BEGIN;

-- Phase 3, Modul 3.7: Anzahlungs-Ledger (DEP-003, DEP-005, DEP-006, DEP-008, DEP-009, DEP-011).
-- Additiv: zwei neue Tabellen. Keine bestehenden Daten werden geändert oder gelöscht.

CREATE TABLE "deposits" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID,
    "reference" TEXT NOT NULL,
    "requiredCents" INTEGER NOT NULL,
    "dueDate" DATE,
    "guestName" TEXT NOT NULL,
    "guestEmail" TEXT,
    "note" TEXT,
    "reservationId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    -- Idempotenzschlüssel der Anlage (Doppelklick, Wiederholung nach verlorener Antwort)
    "createKey" UUID NOT NULL,

    CONSTRAINT "deposits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "deposit_entries" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "depositId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT,
    "externalReference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "reverses" TEXT,
    "locationId" UUID,
    "paymentId" UUID,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "deposit_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deposits_tenantId_createdAt_idx" ON "deposits"("tenantId", "createdAt");
CREATE UNIQUE INDEX "deposits_tenantId_id_key" ON "deposits"("tenantId", "id");
CREATE UNIQUE INDEX "deposits_tenantId_reference_key" ON "deposits"("tenantId", "reference");
CREATE UNIQUE INDEX "deposits_tenantId_createKey_key" ON "deposits"("tenantId", "createKey");
CREATE INDEX "deposit_entries_tenantId_at_idx" ON "deposit_entries"("tenantId", "at");
CREATE UNIQUE INDEX "deposit_entries_tenantId_depositId_idempotencyKey_key" ON "deposit_entries"("tenantId", "depositId", "idempotencyKey");

ALTER TABLE "deposits" ADD CONSTRAINT "deposits_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_tenantId_depositId_fkey" FOREIGN KEY ("tenantId", "depositId") REFERENCES "deposits"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "deposits" ADD CONSTRAINT "deposits_reference" CHECK ("reference" ~ '^AZ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$');
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_required" CHECK ("requiredCents" > 0);
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_type" CHECK ("type" IN ('RECEIVE','APPLY','REVERSE_APPLY','REFUND','CANCEL','FORFEIT'));
-- Vorzeichen je Buchungsart (DEP-008)
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_sign" CHECK (
     ("type" IN ('RECEIVE','REVERSE_APPLY') AND "amountCents" > 0)
  OR ("type" IN ('APPLY','REFUND','FORFEIT') AND "amountCents" < 0)
  OR ("type" = 'CANCEL' AND "amountCents" = 0));
-- Eingang und Erstattung nennen die Zahlungsart; Verrechnungen die Zahlung an der Kasse
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_method" CHECK (
  (("type" IN ('RECEIVE','REFUND')) = ("method" IS NOT NULL))
  AND ("method" IS NULL OR "method" IN ('TRANSFER','EXTERNAL','CARD','CASH')));
ALTER TABLE "deposit_entries" ADD CONSTRAINT "deposit_entries_payment" CHECK (("type" <> 'APPLY') OR ("paymentId" IS NOT NULL));

-- Das Guthaben darf nie negativ werden, auch bei gleichzeitigen Buchungen (zusätzlich zur Sperre im Dienst)
CREATE OR REPLACE FUNCTION boho_deposit_balance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE balance bigint;
BEGIN
  PERFORM 1 FROM "deposits" WHERE "tenantId" = NEW."tenantId" AND "id" = NEW."depositId" FOR UPDATE;
  SELECT COALESCE(SUM("amountCents"), 0) INTO balance FROM "deposit_entries" WHERE "tenantId" = NEW."tenantId" AND "depositId" = NEW."depositId";
  IF balance + NEW."amountCents" < 0 THEN
    RAISE EXCEPTION 'deposit_entries: balance would become negative' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deposit_entries_balance BEFORE INSERT ON "deposit_entries" FOR EACH ROW EXECUTE FUNCTION boho_deposit_balance_guard();
CREATE TRIGGER deposit_entries_append_only BEFORE UPDATE OR DELETE ON "deposit_entries" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER deposit_entries_no_truncate BEFORE TRUNCATE ON "deposit_entries" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER deposits_no_delete BEFORE DELETE ON "deposits" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER deposits_no_truncate BEFORE TRUNCATE ON "deposits" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();

-- Rechte (SEC-014): anlegen; nur Gastangaben und Notiz berichtigen; Buchungen nur anfügen
GRANT SELECT, INSERT ON "deposits", "deposit_entries" TO boho_app;
GRANT UPDATE ("guestName", "guestEmail", "note") ON "deposits" TO boho_app;
GRANT SELECT ON "deposits", "deposit_entries" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['deposits','deposit_entries']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
