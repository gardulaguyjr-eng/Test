BEGIN;

-- Phase 2, Modul 2.2: Katalog, Preise, Steuern (CAT-*, TAX-001/002, I18N-004, GEN-007).
-- Additiv: nur neue Tabellen, keine Änderung bestehender Daten (DB-010, Rückwärtskompatibilität).
-- Teil 1 ist von `prisma migrate diff` erzeugt; Teil 2 enthält, was Prisma nicht ausdrücken kann:
-- Teilindizes, CHECK-Regeln, Rechte der Datenbankrollen (SEC-014) und Row-Level-Security (SEC-024).
-- Hinweis: Die Teilindizes auf price_list_items stehen nicht im Prisma-Schema; Migrationen werden
-- deshalb immer mit `prisma migrate diff` erzeugt und von Hand ergänzt, nie mit `migrate dev`.

-- CreateEnum
CREATE TYPE "SaleContextRule" AS ENUM ('DINE_IN', 'TAKEAWAY', 'ANY');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('SIMPLE', 'MENU', 'OPEN_ITEM');

-- CreateEnum
CREATE TYPE "MenuTaxSplit" AS ENUM ('PROPORTIONAL_REFERENCE_PRICE', 'MENU_TAX_CLASS');

-- CreateTable
CREATE TABLE "tax_classes" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "tax_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rates" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "taxClassId" UUID NOT NULL,
    "saleContext" "SaleContextRule" NOT NULL,
    "rateBp" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "archivedAt" TIMESTAMPTZ(3),
    "archivedBy" UUID,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "parentId" UUID,
    "name" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "color" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_labels" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "color" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "product_labels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modifier_groups" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "minSelect" INTEGER NOT NULL DEFAULT 0,
    "maxSelect" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "modifier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modifier_options" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "kitchenName" TEXT,
    "priceDeltaCents" INTEGER NOT NULL DEFAULT 0,
    "maxQuantity" INTEGER NOT NULL DEFAULT 1,
    "productId" UUID,
    "allergenKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "modifier_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "type" "ProductType" NOT NULL DEFAULT 'SIMPLE',
    "name" JSONB NOT NULL,
    "description" JSONB,
    "kitchenName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "barcode" TEXT,
    "taxClassId" UUID NOT NULL,
    "defaultCourseId" UUID,
    "allergenKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "labelKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "costPriceCents" INTEGER,
    "availabilityWindows" JSONB NOT NULL DEFAULT '[]',
    "availableFrom" DATE,
    "availableTo" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "menuPriceRule" JSONB,
    "menuTaxSplit" "MenuTaxSplit",
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "sku" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_modifier_groups" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "product_modifier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_slots" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "menuProductId" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "courseId" UUID,
    "minSelect" INTEGER NOT NULL DEFAULT 1,
    "maxSelect" INTEGER NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "menu_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_slot_options" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "surchargeCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "menu_slot_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_lists" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "areaIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "saleContext" "SaleContextRule" NOT NULL DEFAULT 'ANY',
    "windows" JSONB NOT NULL DEFAULT '[]',
    "validFrom" DATE,
    "validTo" DATE,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_list_items" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "priceListId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "variantId" UUID,
    "priceCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,

    CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_availability" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "soldOut" BOOLEAN NOT NULL DEFAULT false,
    "soldOutAt" TIMESTAMPTZ(3),
    "soldOutBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "product_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_layouts" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "locationId" UUID,
    "deviceId" UUID,
    "pages" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "pos_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_classes_tenantId_key_key" ON "tax_classes"("tenantId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "tax_classes_tenantId_id_key" ON "tax_classes"("tenantId", "id");

-- CreateIndex
CREATE INDEX "tax_rates_tenantId_taxClassId_idx" ON "tax_rates"("tenantId", "taxClassId");

-- CreateIndex
CREATE INDEX "categories_tenantId_parentId_sortOrder_idx" ON "categories"("tenantId", "parentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "categories_tenantId_id_key" ON "categories"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "courses_tenantId_id_key" ON "courses"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_labels_tenantId_key_key" ON "product_labels"("tenantId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "modifier_groups_tenantId_id_key" ON "modifier_groups"("tenantId", "id");

-- CreateIndex
CREATE INDEX "modifier_options_tenantId_groupId_sortOrder_idx" ON "modifier_options"("tenantId", "groupId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "modifier_options_tenantId_id_key" ON "modifier_options"("tenantId", "id");

-- CreateIndex
CREATE INDEX "products_tenantId_categoryId_sortOrder_idx" ON "products"("tenantId", "categoryId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "products_tenantId_id_key" ON "products"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_tenantId_sku_key" ON "products"("tenantId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "products_tenantId_barcode_key" ON "products"("tenantId", "barcode");

-- CreateIndex
CREATE INDEX "product_variants_tenantId_productId_idx" ON "product_variants"("tenantId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenantId_id_key" ON "product_variants"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_tenantId_sku_key" ON "product_variants"("tenantId", "sku");

-- CreateIndex
CREATE INDEX "product_modifier_groups_tenantId_groupId_idx" ON "product_modifier_groups"("tenantId", "groupId");

-- CreateIndex
CREATE UNIQUE INDEX "product_modifier_groups_productId_groupId_key" ON "product_modifier_groups"("productId", "groupId");

-- CreateIndex
CREATE INDEX "menu_slots_tenantId_menuProductId_idx" ON "menu_slots"("tenantId", "menuProductId");

-- CreateIndex
CREATE UNIQUE INDEX "menu_slots_tenantId_id_key" ON "menu_slots"("tenantId", "id");

-- CreateIndex
CREATE INDEX "menu_slot_options_tenantId_productId_idx" ON "menu_slot_options"("tenantId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "menu_slot_options_slotId_productId_key" ON "menu_slot_options"("slotId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "price_lists_tenantId_id_key" ON "price_lists"("tenantId", "id");

-- CreateIndex
CREATE INDEX "price_list_items_tenantId_priceListId_idx" ON "price_list_items"("tenantId", "priceListId");

-- CreateIndex
CREATE INDEX "price_list_items_tenantId_productId_idx" ON "price_list_items"("tenantId", "productId");

-- CreateIndex
CREATE INDEX "product_availability_tenantId_locationId_idx" ON "product_availability"("tenantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "product_availability_productId_locationId_key" ON "product_availability"("productId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "pos_layouts_tenantId_id_key" ON "pos_layouts"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "tax_classes" ADD CONSTRAINT "tax_classes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_tenantId_taxClassId_fkey" FOREIGN KEY ("tenantId", "taxClassId") REFERENCES "tax_classes"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenantId_parentId_fkey" FOREIGN KEY ("tenantId", "parentId") REFERENCES "categories"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_labels" ADD CONSTRAINT "product_labels_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modifier_groups" ADD CONSTRAINT "modifier_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modifier_options" ADD CONSTRAINT "modifier_options_tenantId_groupId_fkey" FOREIGN KEY ("tenantId", "groupId") REFERENCES "modifier_groups"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modifier_options" ADD CONSTRAINT "modifier_options_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "categories"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_taxClassId_fkey" FOREIGN KEY ("tenantId", "taxClassId") REFERENCES "tax_classes"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenantId_defaultCourseId_fkey" FOREIGN KEY ("tenantId", "defaultCourseId") REFERENCES "courses"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_tenantId_groupId_fkey" FOREIGN KEY ("tenantId", "groupId") REFERENCES "modifier_groups"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_slots" ADD CONSTRAINT "menu_slots_tenantId_menuProductId_fkey" FOREIGN KEY ("tenantId", "menuProductId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_slots" ADD CONSTRAINT "menu_slots_tenantId_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "courses"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_slot_options" ADD CONSTRAINT "menu_slot_options_tenantId_slotId_fkey" FOREIGN KEY ("tenantId", "slotId") REFERENCES "menu_slots"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_slot_options" ADD CONSTRAINT "menu_slot_options_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_tenantId_priceListId_fkey" FOREIGN KEY ("tenantId", "priceListId") REFERENCES "price_lists"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_tenantId_variantId_fkey" FOREIGN KEY ("tenantId", "variantId") REFERENCES "product_variants"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_availability" ADD CONSTRAINT "product_availability_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "products"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_availability" ADD CONSTRAINT "product_availability_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_layouts" ADD CONSTRAINT "pos_layouts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_layouts" ADD CONSTRAINT "pos_layouts_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_layouts" ADD CONSTRAINT "pos_layouts_tenantId_deviceId_fkey" FOREIGN KEY ("tenantId", "deviceId") REFERENCES "devices"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- Teil 2: Regeln, Rechte, Mandantentrennung
-- ---------------------------------------------------------------------------------------------

-- Ein Preis je (Liste, Artikel) ohne Variante bzw. je (Liste, Artikel, Variante).
CREATE UNIQUE INDEX "price_list_items_product_key" ON "price_list_items" ("priceListId", "productId") WHERE "variantId" IS NULL;
CREATE UNIQUE INDEX "price_list_items_variant_key" ON "price_list_items" ("priceListId", "productId", "variantId") WHERE "variantId" IS NOT NULL;

ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_rate_range" CHECK ("rateBp" BETWEEN 0 AND 10000);
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_valid_range" CHECK ("validTo" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_price_nonnegative" CHECK ("priceCents" >= 0);
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_valid_range" CHECK ("validTo" IS NULL OR "validFrom" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "modifier_groups" ADD CONSTRAINT "modifier_groups_min_max" CHECK ("minSelect" >= 0 AND "maxSelect" >= 1 AND "minSelect" <= "maxSelect");
ALTER TABLE "modifier_options" ADD CONSTRAINT "modifier_options_max_quantity" CHECK ("maxQuantity" >= 1);
ALTER TABLE "menu_slots" ADD CONSTRAINT "menu_slots_min_max" CHECK ("minSelect" >= 0 AND "maxSelect" >= 1 AND "minSelect" <= "maxSelect");
ALTER TABLE "products" ADD CONSTRAINT "products_cost_nonnegative" CHECK ("costPriceCents" IS NULL OR "costPriceCents" >= 0);
ALTER TABLE "products" ADD CONSTRAINT "products_menu_rule" CHECK (("type" = 'MENU') = ("menuPriceRule" IS NOT NULL));
ALTER TABLE "products" ADD CONSTRAINT "products_available_range" CHECK ("availableTo" IS NULL OR "availableFrom" IS NULL OR "availableTo" >= "availableFrom");
ALTER TABLE "categories" ADD CONSTRAINT "categories_not_own_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id");

-- Anwendungsrolle: Stammdaten anlegen und ändern, nie löschen (DB-011). Steuersätze sind
-- unveränderlich, nur die Archivierung ist erlaubt. Zuordnungstabellen sind Konfiguration und
-- werden beim Ändern ersetzt (DELETE erlaubt; keine Bewegungsdaten).
GRANT SELECT, INSERT, UPDATE ON "tax_classes", "categories", "courses", "product_labels", "modifier_groups",
  "modifier_options", "products", "product_variants", "menu_slots", "price_lists", "product_availability",
  "pos_layouts" TO boho_app;
GRANT SELECT, INSERT ON "tax_rates" TO boho_app;
GRANT UPDATE ("archivedAt", "archivedBy") ON "tax_rates" TO boho_app;
GRANT SELECT, INSERT, DELETE ON "product_modifier_groups", "menu_slot_options", "price_list_items" TO boho_app;

GRANT SELECT ON "tax_classes", "tax_rates", "categories", "courses", "product_labels", "modifier_groups",
  "modifier_options", "products", "product_variants", "product_modifier_groups", "menu_slots",
  "menu_slot_options", "price_lists", "price_list_items", "product_availability", "pos_layouts" TO boho_report;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tax_classes','tax_rates','categories','courses','product_labels','modifier_groups',
    'modifier_options','products','product_variants','product_modifier_groups','menu_slots','menu_slot_options',
    'price_lists','price_list_items','product_availability','pos_layouts']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
