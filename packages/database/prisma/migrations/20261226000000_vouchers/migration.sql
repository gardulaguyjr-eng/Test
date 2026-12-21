BEGIN;

-- Phase 3, Modul 3.6: Gutscheine (VOU-001…019, SEC-009/010, SEC-022).
-- Additiv: zwei neue Tabellen. Keine bestehenden Daten werden geändert oder gelöscht.

-- CreateTable
CREATE TABLE "vouchers" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID,
    "codeHash" TEXT NOT NULL,
    "codeEnc" TEXT NOT NULL,
    "codeLast4" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "saleInvoiceId" UUID,
    "saleLineId" UUID,
    "buyerName" TEXT,
    "buyerEmail" TEXT,
    "recipientName" TEXT,
    "recipientEmail" TEXT,
    "message" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_entries" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "voucherId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "validUntil" DATE,
    "idempotencyKey" TEXT NOT NULL,
    "reverses" TEXT,
    "locationId" UUID,
    "invoiceId" UUID,
    "paymentId" UUID,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "voucher_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vouchers_tenantId_createdAt_idx" ON "vouchers"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_tenantId_id_key" ON "vouchers"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_tenantId_codeHash_key" ON "vouchers"("tenantId", "codeHash");

-- CreateIndex
CREATE INDEX "voucher_entries_tenantId_at_idx" ON "voucher_entries"("tenantId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_entries_tenantId_voucherId_idempotencyKey_key" ON "voucher_entries"("tenantId", "voucherId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_entries" ADD CONSTRAINT "voucher_entries_tenantId_voucherId_fkey" FOREIGN KEY ("tenantId", "voucherId") REFERENCES "vouchers"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_entries" ADD CONSTRAINT "voucher_entries_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_kind" CHECK ("kind" IN ('FIXED', 'OPEN'));
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_purpose" CHECK ("purpose" IN ('SINGLE', 'MULTI'));
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_source" CHECK ("source" IN ('POS', 'ONLINE', 'IMPORT'));
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_code" CHECK ("codeHash" ~ '^[0-9a-f]{64}$' AND length("codeLast4") = 4);
ALTER TABLE "voucher_entries" ADD CONSTRAINT "voucher_entries_type" CHECK ("type" IN ('ISSUE','IMPORT','REDEEM','REVERSE_REDEEM','EXTEND','CANCEL','REFUND','EXPIRE','BLOCK','UNBLOCK'));
-- Vorzeichen je Buchungsart (VOU-006); CANCEL/EXPIRE dürfen 0 sein (Restwert 0)
ALTER TABLE "voucher_entries" ADD CONSTRAINT "voucher_entries_sign" CHECK (
     ("type" IN ('ISSUE','IMPORT','REVERSE_REDEEM') AND "amountCents" > 0)
  OR ("type" IN ('REDEEM','REFUND') AND "amountCents" < 0)
  OR ("type" IN ('CANCEL','EXPIRE') AND "amountCents" <= 0)
  OR ("type" IN ('EXTEND','BLOCK','UNBLOCK') AND "amountCents" = 0));
ALTER TABLE "voucher_entries" ADD CONSTRAINT "voucher_entries_validity" CHECK (("type" IN ('ISSUE','IMPORT','EXTEND')) = ("validUntil" IS NOT NULL));

-- Der Restwert darf nie negativ werden, auch bei gleichzeitigen Buchungen (zusätzlich zur Sperre im Dienst)
CREATE OR REPLACE FUNCTION boho_voucher_balance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE balance bigint;
BEGIN
  PERFORM 1 FROM "vouchers" WHERE "tenantId" = NEW."tenantId" AND "id" = NEW."voucherId" FOR UPDATE;
  SELECT COALESCE(SUM("amountCents"), 0) INTO balance FROM "voucher_entries" WHERE "tenantId" = NEW."tenantId" AND "voucherId" = NEW."voucherId";
  IF balance + NEW."amountCents" < 0 THEN
    RAISE EXCEPTION 'voucher_entries: balance would become negative' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_entries_balance BEFORE INSERT ON "voucher_entries" FOR EACH ROW EXECUTE FUNCTION boho_voucher_balance_guard();
CREATE TRIGGER voucher_entries_append_only BEFORE UPDATE OR DELETE ON "voucher_entries" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER voucher_entries_no_truncate BEFORE TRUNCATE ON "voucher_entries" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER vouchers_no_delete BEFORE DELETE ON "vouchers" FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER vouchers_no_truncate BEFORE TRUNCATE ON "vouchers" FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();

-- Rechte (SEC-014): Gutscheine anlegen; nur Käufer-/Empfängerangaben änderbar (Berichtigung, Anonymisierung);
-- Buchungen nur anfügen
GRANT SELECT, INSERT ON "vouchers", "voucher_entries" TO boho_app;
GRANT UPDATE ("buyerName", "buyerEmail", "recipientName", "recipientEmail", "message") ON "vouchers" TO boho_app;
GRANT SELECT ON "vouchers", "voucher_entries" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vouchers','voucher_entries']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
