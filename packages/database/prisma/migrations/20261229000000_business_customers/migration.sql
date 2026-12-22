BEGIN;

-- Phase 3, Modul 3.8a: Firmenkunden für Firmenrechnungen (GST-008, INV-007).
-- Additiv: eine neue Tabelle. Keine bestehenden Daten werden geändert oder gelöscht.

-- CreateTable
CREATE TABLE "business_customers" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "addressLines" TEXT[],
    "vatNumber" TEXT,
    "extra" JSONB NOT NULL DEFAULT '{}',
    "email" TEXT,
    "locale" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),
    CONSTRAINT "business_customers_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "business_customers_tenantId_name_idx" ON "business_customers"("tenantId", "name");
-- CreateIndex
CREATE UNIQUE INDEX "business_customers_tenantId_id_key" ON "business_customers"("tenantId", "id");
-- AddForeignKey
ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Plausibilität (Eingaben werden zusätzlich in der API geprüft)
ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 200);
ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_address_check" CHECK (cardinality("addressLines") <= 6);
ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_locale_check" CHECK ("locale" IS NULL OR "locale" IN ('fr', 'de', 'en'));
ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_extra_check" CHECK (jsonb_typeof("extra") = 'object');

-- Rechte (SEC-014): anlegen und berichtigen, nie löschen (archivieren über archivedAt)
GRANT SELECT, INSERT, UPDATE ON "business_customers" TO boho_app;
GRANT SELECT ON "business_customers" TO boho_report;

-- Mandantentrennung (SEC-024)
ALTER TABLE "business_customers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "business_customers" FOR ALL TO boho_app, boho_report
  USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant());

COMMIT;
