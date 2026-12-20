BEGIN;

-- Phase 2, Modul 2.3: Tischplan und Produktionsstationen (TBL-001…004, CAT-013, CAT-016,
-- PRT-001, 006, 007, 016, 017, 019, 021).
-- Additiv: neue Tabellen sowie zwei neue, optionale Spalten (products.productionStationId,
-- pos_layouts.areaId); bestehende Daten bleiben unverändert (DB-010).
-- Teil 1 ist von `prisma migrate diff` erzeugt; Teil 2 enthält Teilindizes, CHECK-Regeln, Rechte und RLS.

-- CreateEnum
CREATE TYPE "AreaType" AS ENUM ('INDOOR', 'VERANDA', 'TERRACE', 'GARDEN', 'OTHER');

-- CreateEnum
CREATE TYPE "TableShape" AS ENUM ('ROUND', 'SQUARE', 'RECTANGLE');

-- CreateEnum
CREATE TYPE "StationType" AS ENUM ('KITCHEN', 'COLD', 'BAR', 'DESSERT', 'PASS', 'OTHER');

-- CreateEnum
CREATE TYPE "StationOutput" AS ENUM ('PRINTER', 'KDS', 'BOTH');

-- CreateEnum
CREATE TYPE "TicketMode" AS ENUM ('SINGLE', 'COLLECTIVE');

-- AlterTable
ALTER TABLE "pos_layouts" ADD COLUMN     "areaId" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "productionStationId" UUID;

-- CreateTable
CREATE TABLE "areas" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "type" "AreaType" NOT NULL,
    "capacity" INTEGER NOT NULL,
    "weatherDependent" BOOLEAN NOT NULL DEFAULT false,
    "planWidth" INTEGER NOT NULL DEFAULT 1000,
    "planHeight" INTEGER NOT NULL DEFAULT 700,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tables" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "areaId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "seatsMin" INTEGER NOT NULL,
    "seatsMax" INTEGER NOT NULL,
    "shape" "TableShape" NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "accessible" BOOLEAN NOT NULL DEFAULT false,
    "strollerOk" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "onlineBookable" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "table_combinations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "seatsMin" INTEGER NOT NULL,
    "seatsMax" INTEGER NOT NULL,
    "onlineBookable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "table_combinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "table_combination_tables" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "combinationId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "table_combination_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_stations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "type" "StationType" NOT NULL,
    "output" "StationOutput" NOT NULL DEFAULT 'PRINTER',
    "ticketMode" "TicketMode" NOT NULL DEFAULT 'COLLECTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "production_stations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "printers" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 9100,
    "model" TEXT,
    "codePage" TEXT NOT NULL DEFAULT 'CP858',
    "paperWidthMm" INTEGER NOT NULL DEFAULT 80,
    "fallbackPrinterId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "printers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "station_routes" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "printerId" UUID NOT NULL,
    "areaId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "station_routes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "areas_tenantId_locationId_sortOrder_idx" ON "areas"("tenantId", "locationId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "areas_tenantId_id_key" ON "areas"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "areas_tenantId_id_locationId_key" ON "areas"("tenantId", "id", "locationId");

-- CreateIndex
CREATE INDEX "tables_tenantId_areaId_idx" ON "tables"("tenantId", "areaId");

-- CreateIndex
CREATE UNIQUE INDEX "tables_tenantId_id_key" ON "tables"("tenantId", "id");

-- CreateIndex
CREATE INDEX "table_combinations_tenantId_locationId_idx" ON "table_combinations"("tenantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "table_combinations_tenantId_id_key" ON "table_combinations"("tenantId", "id");

-- CreateIndex
CREATE INDEX "table_combination_tables_tenantId_tableId_idx" ON "table_combination_tables"("tenantId", "tableId");

-- CreateIndex
CREATE UNIQUE INDEX "table_combination_tables_combinationId_tableId_key" ON "table_combination_tables"("combinationId", "tableId");

-- CreateIndex
CREATE UNIQUE INDEX "production_stations_tenantId_id_key" ON "production_stations"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "production_stations_tenantId_key_key" ON "production_stations"("tenantId", "key");

-- CreateIndex
CREATE INDEX "printers_tenantId_locationId_idx" ON "printers"("tenantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "printers_tenantId_id_key" ON "printers"("tenantId", "id");

-- CreateIndex
CREATE INDEX "station_routes_tenantId_stationId_idx" ON "station_routes"("tenantId", "stationId");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_productionStationId_fkey" FOREIGN KEY ("tenantId", "productionStationId") REFERENCES "production_stations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_layouts" ADD CONSTRAINT "pos_layouts_tenantId_areaId_fkey" FOREIGN KEY ("tenantId", "areaId") REFERENCES "areas"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "areas" ADD CONSTRAINT "areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "areas" ADD CONSTRAINT "areas_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_tenantId_areaId_locationId_fkey" FOREIGN KEY ("tenantId", "areaId", "locationId") REFERENCES "areas"("tenantId", "id", "locationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_combinations" ADD CONSTRAINT "table_combinations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_combinations" ADD CONSTRAINT "table_combinations_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_combination_tables" ADD CONSTRAINT "table_combination_tables_tenantId_combinationId_fkey" FOREIGN KEY ("tenantId", "combinationId") REFERENCES "table_combinations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_combination_tables" ADD CONSTRAINT "table_combination_tables_tenantId_tableId_fkey" FOREIGN KEY ("tenantId", "tableId") REFERENCES "tables"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_stations" ADD CONSTRAINT "production_stations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "printers" ADD CONSTRAINT "printers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "printers" ADD CONSTRAINT "printers_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "printers" ADD CONSTRAINT "printers_tenantId_fallbackPrinterId_fkey" FOREIGN KEY ("tenantId", "fallbackPrinterId") REFERENCES "printers"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "station_routes" ADD CONSTRAINT "station_routes_tenantId_stationId_fkey" FOREIGN KEY ("tenantId", "stationId") REFERENCES "production_stations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "station_routes" ADD CONSTRAINT "station_routes_tenantId_printerId_fkey" FOREIGN KEY ("tenantId", "printerId") REFERENCES "printers"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "station_routes" ADD CONSTRAINT "station_routes_tenantId_areaId_fkey" FOREIGN KEY ("tenantId", "areaId") REFERENCES "areas"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================================
-- Teil 2: Regeln, Rechte, Mandantentrennung
-- =============================================================================================

-- Tischname je Standort eindeutig unter den nicht archivierten Tischen; ebenso Kombinationen
CREATE UNIQUE INDEX "tables_location_name_active" ON "tables" ("tenantId", "locationId", lower("name")) WHERE "archivedAt" IS NULL;
CREATE UNIQUE INDEX "table_combinations_location_name_active" ON "table_combinations" ("tenantId", "locationId", lower("name")) WHERE "archivedAt" IS NULL;

ALTER TABLE "areas" ADD CONSTRAINT "areas_capacity" CHECK ("capacity" BETWEEN 0 AND 2000);
ALTER TABLE "areas" ADD CONSTRAINT "areas_plan_size" CHECK ("planWidth" BETWEEN 100 AND 5000 AND "planHeight" BETWEEN 100 AND 5000);
ALTER TABLE "tables" ADD CONSTRAINT "tables_seats" CHECK ("seatsMin" >= 1 AND "seatsMax" >= "seatsMin" AND "seatsMax" <= 100);
ALTER TABLE "tables" ADD CONSTRAINT "tables_geometry" CHECK ("x" BETWEEN 0 AND 5000 AND "y" BETWEEN 0 AND 5000 AND "width" BETWEEN 10 AND 1000 AND "height" BETWEEN 10 AND 1000 AND "rotation" BETWEEN 0 AND 359);
ALTER TABLE "table_combinations" ADD CONSTRAINT "table_combinations_seats" CHECK ("seatsMin" >= 1 AND "seatsMax" >= "seatsMin" AND "seatsMax" <= 300);
ALTER TABLE "printers" ADD CONSTRAINT "printers_port" CHECK ("port" BETWEEN 1 AND 65535);
ALTER TABLE "printers" ADD CONSTRAINT "printers_paper_width" CHECK ("paperWidthMm" IN (58, 80));
ALTER TABLE "printers" ADD CONSTRAINT "printers_not_own_fallback" CHECK ("fallbackPrinterId" IS NULL OR "fallbackPrinterId" <> "id");

-- Rechte (SEC-014): Stammdaten werden archiviert, nicht gelöscht; Zuordnungstabellen werden ersetzt.
GRANT SELECT, INSERT, UPDATE ON "areas", "tables", "table_combinations", "production_stations", "printers" TO boho_app;
GRANT SELECT, INSERT, DELETE ON "table_combination_tables", "station_routes" TO boho_app;
GRANT SELECT ON "areas", "tables", "table_combinations", "table_combination_tables", "production_stations",
  "printers", "station_routes" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['areas','tables','table_combinations','table_combination_tables',
    'production_stations','printers','station_routes']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
