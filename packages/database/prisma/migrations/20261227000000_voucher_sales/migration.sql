BEGIN;
-- Modul 3.6b: Gutscheinverkauf an der Kasse (nur hinzufügend, keine Datenänderung)

-- Artikel, deren Verkauf einen Gutschein ausgibt (Mehrzweckgutschein, Steuer erst bei Einlösung, DEC-065).
-- Fester Wert: einfacher Artikel; frei wählbarer Wert: offener Artikel.
ALTER TABLE "products" ADD COLUMN "voucher" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD CONSTRAINT "products_voucher_kind" CHECK (NOT "voucher" OR "type" IN ('SIMPLE', 'OPEN_ITEM'));

-- Verkaufsschlüssel je Gutscheineinheit eines Belegs (Beleg, Position, Einheit): Idempotenz der Ausgabe
ALTER TABLE "vouchers" ADD COLUMN "saleKey" TEXT;
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_sale_key" CHECK ("saleKey" IS NULL OR ("source" = 'POS' AND "saleInvoiceId" IS NOT NULL AND length("saleKey") BETWEEN 10 AND 120));
CREATE UNIQUE INDEX "vouchers_tenantId_saleKey_key" ON "vouchers"("tenantId", "saleKey");

COMMIT;
