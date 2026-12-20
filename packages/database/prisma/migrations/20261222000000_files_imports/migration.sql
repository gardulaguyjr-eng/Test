BEGIN;

-- Phase 2, Modul 2.4–2.5: Dateien und Importe (SEC-011, GEN-008, CAT-019, MIG-001, MIG-007, MIG-008).
-- Additiv: neue Tabellen files, import_runs, import_rows und eine neue, optionale Spalte
-- products.imageFileId; bestehende Daten bleiben unverändert (DB-010).
-- Teil 1 ist von `prisma migrate diff` erzeugt; Teil 2 enthält CHECK-Regeln, Rechte und RLS.

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('PRODUCT_IMAGE', 'LOGO');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('CLEAN', 'REJECTED');

-- CreateEnum
CREATE TYPE "ImportKind" AS ENUM ('CATALOG_PRODUCTS');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEWED', 'APPLIED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "ImportAction" AS ENUM ('CREATE', 'UPDATE', 'UNCHANGED', 'ERROR');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "imageFileId" UUID;

-- CreateTable
CREATE TABLE "files" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "status" "FileStatus" NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT,
    "scanEngine" TEXT NOT NULL,
    "scanSignature" TEXT,
    "originalName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_runs" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "format" TEXT NOT NULL,
    "fileName" TEXT,
    "sourceSha256" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "status" "ImportStatus" NOT NULL,
    "summary" JSONB NOT NULL,
    "planHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "appliedAt" TIMESTAMPTZ(3),
    "appliedBy" UUID,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "import_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "key" TEXT,
    "action" "ImportAction" NOT NULL,
    "errors" JSONB NOT NULL,
    "changes" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "files_tenantId_sha256_idx" ON "files"("tenantId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "files_tenantId_id_key" ON "files"("tenantId", "id");

-- CreateIndex
CREATE INDEX "import_runs_tenantId_createdAt_idx" ON "import_runs"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "import_runs_tenantId_id_key" ON "import_runs"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "import_rows_tenantId_runId_rowNumber_key" ON "import_rows"("tenantId", "runId", "rowNumber");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_imageFileId_fkey" FOREIGN KEY ("tenantId", "imageFileId") REFERENCES "files"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "files" ADD CONSTRAINT "files_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "import_runs"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================================
-- Teil 2: Regeln, Rechte, Mandantentrennung
-- =============================================================================================

ALTER TABLE "files" ADD CONSTRAINT "files_size" CHECK ("sizeBytes" BETWEEN 1 AND 10485760);
ALTER TABLE "files" ADD CONSTRAINT "files_sha256" CHECK ("sha256" ~ '^[0-9a-f]{64}$');
-- Nur freigegebene Dateien haben einen Inhalt im Objektspeicher (SEC-011)
ALTER TABLE "files" ADD CONSTRAINT "files_storage_only_clean" CHECK (("status" = 'CLEAN') = ("storageKey" IS NOT NULL));
ALTER TABLE "files" ADD CONSTRAINT "files_mime" CHECK ("mimeType" IN ('image/png', 'image/jpeg', 'image/webp'));
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_format" CHECK ("format" IN ('csv', 'xlsx'));
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_applied" CHECK (("status" = 'APPLIED') = ("appliedAt" IS NOT NULL));
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_row_number" CHECK ("rowNumber" >= 1);

-- Rechte (SEC-014): Dateien und Läufe werden archiviert bzw. abgeschlossen, nie gelöscht;
-- Importzeilen sind ein unveränderliches Protokoll.
GRANT SELECT, INSERT, UPDATE ON "files", "import_runs" TO boho_app;
GRANT SELECT, INSERT ON "import_rows" TO boho_app;
GRANT SELECT ON "files", "import_runs", "import_rows" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['files','import_runs','import_rows']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
