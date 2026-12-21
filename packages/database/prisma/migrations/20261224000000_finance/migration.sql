BEGIN;

-- Phase 3, Modul 3.4: Finanzdaten in der Cloud (DB-007, DB-013, DB-016, INV-004, OFF-027).
-- Additiv: neue Tabellen number_sequences, cash_registers, invoices, payments,
-- payment_status_changes, refunds, cash_session_events, cash_movements. Einzige Änderung an
-- Bestehendem: die Prüfregel orders_status erlaubt zusätzlich CLOSED (Tisch geschlossen, Modul 3.3).
-- Keine Daten werden geändert oder gelöscht.

-- CreateEnum
CREATE TYPE "NumberSequenceType" AS ENUM ('RECEIPT', 'INVOICE', 'CREDIT_NOTE');

-- CreateTable
CREATE TABLE "number_sequences" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "type" "NumberSequenceType" NOT NULL,
    "prefix" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "archivedAt" TIMESTAMPTZ(3),
    "archivedBy" UUID,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_registers" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "deviceIds" UUID[],
    "receiptPrinterId" UUID,
    "drawerPrinterId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "number" TEXT,
    "sequenceId" UUID,
    "sequenceNo" INTEGER,
    "training" BOOLEAN NOT NULL,
    "businessDate" DATE NOT NULL,
    "orderId" UUID,
    "correctsId" UUID,
    "totalGrossCents" INTEGER NOT NULL,
    "totalNetCents" INTEGER NOT NULL,
    "totalTaxCents" INTEGER NOT NULL,
    "tipCents" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "previousHash" TEXT,
    "snapshot" JSONB NOT NULL,
    "locationSeq" INTEGER NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "tipCents" INTEGER NOT NULL,
    "givenCents" INTEGER,
    "changeCents" INTEGER NOT NULL,
    "reference" TEXT,
    "cashSessionId" UUID,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "locationSeq" INTEGER NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_status_changes" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "by" UUID NOT NULL,
    "locationSeq" INTEGER NOT NULL,

    CONSTRAINT "payment_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "by" UUID NOT NULL,
    "locationSeq" INTEGER NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_session_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "cashSessionId" UUID NOT NULL,
    "registerId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "openingFloatCents" INTEGER,
    "expectedCents" INTEGER,
    "countedCents" INTEGER,
    "differenceCents" INTEGER,
    "counts" JSONB,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "by" UUID NOT NULL,
    "locationSeq" INTEGER NOT NULL,

    CONSTRAINT "cash_session_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "movementId" TEXT NOT NULL,
    "cashSessionId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT,
    "employeeId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "locationSeq" INTEGER NOT NULL,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "number_sequences_tenantId_locationId_idx" ON "number_sequences"("tenantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "number_sequences_tenantId_id_key" ON "number_sequences"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "number_sequences_tenantId_locationId_prefix_key" ON "number_sequences"("tenantId", "locationId", "prefix");

-- CreateIndex
CREATE INDEX "cash_registers_tenantId_locationId_idx" ON "cash_registers"("tenantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "cash_registers_tenantId_id_key" ON "cash_registers"("tenantId", "id");

-- CreateIndex
CREATE INDEX "invoices_tenantId_locationId_businessDate_idx" ON "invoices"("tenantId", "locationId", "businessDate");

-- CreateIndex
CREATE INDEX "invoices_tenantId_orderId_idx" ON "invoices"("tenantId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenantId_id_key" ON "invoices"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenantId_hash_key" ON "invoices"("tenantId", "hash");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenantId_sequenceId_sequenceNo_key" ON "invoices"("tenantId", "sequenceId", "sequenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenantId_locationId_number_key" ON "invoices"("tenantId", "locationId", "number");

-- CreateIndex
CREATE INDEX "payments_tenantId_locationId_createdAt_idx" ON "payments"("tenantId", "locationId", "createdAt");

-- CreateIndex
CREATE INDEX "payments_tenantId_orderId_idx" ON "payments"("tenantId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenantId_id_key" ON "payments"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_status_changes_tenantId_paymentId_status_key" ON "payment_status_changes"("tenantId", "paymentId", "status");

-- CreateIndex
CREATE INDEX "refunds_tenantId_creditNoteId_idx" ON "refunds"("tenantId", "creditNoteId");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_tenantId_id_key" ON "refunds"("tenantId", "id");

-- CreateIndex
CREATE INDEX "cash_session_events_tenantId_locationId_businessDate_idx" ON "cash_session_events"("tenantId", "locationId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "cash_session_events_tenantId_cashSessionId_kind_key" ON "cash_session_events"("tenantId", "cashSessionId", "kind");

-- CreateIndex
CREATE INDEX "cash_movements_tenantId_cashSessionId_idx" ON "cash_movements"("tenantId", "cashSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_tenantId_locationId_movementId_key" ON "cash_movements"("tenantId", "locationId", "movementId");

-- AddForeignKey
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_status_changes" ADD CONSTRAINT "payment_status_changes_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_session_events" ADD CONSTRAINT "cash_session_events_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prüfregeln
ALTER TABLE "orders" DROP CONSTRAINT "orders_status";
ALTER TABLE "orders" ADD CONSTRAINT "orders_status" CHECK ("status" IN ('OPEN', 'CANCELLED', 'MERGED', 'CLOSED'));
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_prefix" CHECK ("prefix" ~ '^[A-Z0-9-]{0,12}$');
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_archived" CHECK (("archivedAt" IS NULL) = ("archivedBy" IS NULL));
-- je Standort und Belegart höchstens ein aktiver Nummernkreis
CREATE UNIQUE INDEX "number_sequences_active_key" ON "number_sequences"("tenantId", "locationId", "type") WHERE "archivedAt" IS NULL;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_type" CHECK ("type" IN ('RECEIPT', 'INVOICE', 'CREDIT_NOTE'));
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_numbering" CHECK (
  ("training" AND "number" IS NULL AND "sequenceId" IS NULL AND "sequenceNo" IS NULL)
  OR (NOT "training" AND "number" IS NOT NULL AND "sequenceId" IS NOT NULL AND "sequenceNo" >= 1));
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_hash" CHECK ("hash" ~ '^[0-9a-f]{64}$' AND ("previousHash" IS NULL OR "previousHash" ~ '^[0-9a-f]{64}$'));
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_totals" CHECK ("totalGrossCents" = "totalNetCents" + "totalTaxCents");
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credit" CHECK (("type" = 'CREDIT_NOTE') = ("correctsId" IS NOT NULL));
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_seq" CHECK ("locationSeq" >= 1);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amounts" CHECK ("amountCents" > 0 AND "tipCents" >= 0 AND "changeCents" >= 0);
ALTER TABLE "payment_status_changes" ADD CONSTRAINT "payment_status_changes_status" CHECK ("status" IN ('CREATED', 'PENDING', 'UNKNOWN', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'));
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount" CHECK ("amountCents" > 0);
ALTER TABLE "cash_session_events" ADD CONSTRAINT "cash_session_events_kind" CHECK ("kind" IN ('OPENED', 'CLOSED'));
ALTER TABLE "cash_session_events" ADD CONSTRAINT "cash_session_events_closing" CHECK (
  ("kind" = 'OPENED' AND "openingFloatCents" >= 0 AND "expectedCents" IS NULL)
  OR ("kind" = 'CLOSED' AND "expectedCents" IS NOT NULL AND "countedCents" >= 0 AND "differenceCents" = "countedCents" - "expectedCents"));

-- Finanzdatensätze sind unveränderlich (DB-007, Regel 11)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices','payments','payment_status_changes','refunds','cash_session_events','cash_movements']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION boho_reject_modification()', t || '_append_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification()', t || '_no_truncate', t);
  END LOOP;
END $$;

-- Rechte (SEC-014): Finanzdaten nur anfügen; Nummernkreise nur archivieren (Präfix bleibt);
-- Kassen fortschreiben und archivieren, nie löschen.
GRANT SELECT, INSERT ON "invoices", "payments", "payment_status_changes", "refunds", "cash_session_events", "cash_movements" TO boho_app;
GRANT SELECT, INSERT ON "number_sequences" TO boho_app;
GRANT UPDATE ("archivedAt", "archivedBy") ON "number_sequences" TO boho_app;
GRANT SELECT, INSERT, UPDATE ON "cash_registers" TO boho_app;
GRANT SELECT ON "number_sequences", "cash_registers", "invoices", "payments", "payment_status_changes", "refunds", "cash_session_events", "cash_movements" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['number_sequences','cash_registers','invoices','payments','payment_status_changes','refunds','cash_session_events','cash_movements']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
