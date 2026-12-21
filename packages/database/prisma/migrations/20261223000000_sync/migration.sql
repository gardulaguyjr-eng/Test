BEGIN;

-- Phase 2, Modul 2.9: Abgleich Bridge ↔ Cloud (OFF-004…OFF-008, OFF-023, AUD-006, MON-007).
-- Additiv: neue Tabellen master_data_versions, domain_events, sync_cursors, sync_conflicts,
-- bridge_heartbeats, orders sowie zwei neue Spalten mit Standardwert (printers.statusQuery,
-- production_stations.locale). Bestehende Daten bleiben unverändert (DB-010).

-- AlterTable
ALTER TABLE "printers" ADD COLUMN     "statusQuery" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "production_stations" ADD COLUMN     "locale" TEXT;

-- CreateTable
CREATE TABLE "master_data_versions" (
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "master_data_versions_pkey" PRIMARY KEY ("tenantId","locationId")
);

-- CreateTable
CREATE TABLE "domain_events" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "locationSeq" INTEGER NOT NULL,
    "eventId" UUID NOT NULL,
    "commandType" TEXT NOT NULL,
    "orderId" UUID,
    "actorId" UUID NOT NULL,
    "approvedBy" UUID,
    "deviceId" UUID NOT NULL,
    "envelope" JSONB NOT NULL,
    "deviceIssuedAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_cursors" (
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "stream" TEXT NOT NULL,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sync_cursors_pkey" PRIMARY KEY ("tenantId","locationId","stream")
);

-- CreateTable
CREATE TABLE "sync_conflicts" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "stream" TEXT NOT NULL,
    "atSeq" INTEGER NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),
    "resolvedBy" UUID,
    "resolution" TEXT,

    CONSTRAINT "sync_conflicts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bridge_heartbeats" (
    "deviceId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
    "bridgeTime" TIMESTAMPTZ(3) NOT NULL,
    "appVersion" TEXT,
    "journalSeq" INTEGER NOT NULL,
    "cloudAckedSeq" INTEGER NOT NULL,
    "auditBacklog" INTEGER NOT NULL,
    "masterDataVersion" INTEGER,
    "printers" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "bridge_heartbeats_pkey" PRIMARY KEY ("deviceId")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "serviceType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "tableIds" UUID[],
    "guestCount" INTEGER,
    "ownerId" UUID NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastActivityAt" TIMESTAMPTZ(3) NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "lastSeq" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "domain_events_tenantId_orderId_idx" ON "domain_events"("tenantId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "domain_events_tenantId_eventId_key" ON "domain_events"("tenantId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "domain_events_tenantId_locationId_locationSeq_key" ON "domain_events"("tenantId", "locationId", "locationSeq");

-- CreateIndex
CREATE INDEX "sync_conflicts_tenantId_resolvedAt_idx" ON "sync_conflicts"("tenantId", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "sync_conflicts_tenantId_locationId_stream_atSeq_key" ON "sync_conflicts"("tenantId", "locationId", "stream", "atSeq");

-- CreateIndex
CREATE INDEX "bridge_heartbeats_tenantId_locationId_idx" ON "bridge_heartbeats"("tenantId", "locationId");

-- CreateIndex
CREATE INDEX "orders_tenantId_locationId_status_idx" ON "orders"("tenantId", "locationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "orders_tenantId_id_key" ON "orders"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "master_data_versions" ADD CONSTRAINT "master_data_versions_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain_events" ADD CONSTRAINT "domain_events_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_cursors" ADD CONSTRAINT "sync_cursors_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bridge_heartbeats" ADD CONSTRAINT "bridge_heartbeats_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_tenantId_locationId_fkey" FOREIGN KEY ("tenantId", "locationId") REFERENCES "locations"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================================
-- Teil 2: Regeln, Rechte, Mandantentrennung
-- =============================================================================================

ALTER TABLE "production_stations" ADD CONSTRAINT "production_stations_locale" CHECK ("locale" IS NULL OR "locale" IN ('fr', 'de', 'en'));
ALTER TABLE "master_data_versions" ADD CONSTRAINT "master_data_versions_version" CHECK ("version" >= 1);
ALTER TABLE "master_data_versions" ADD CONSTRAINT "master_data_versions_hash" CHECK ("contentHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "domain_events" ADD CONSTRAINT "domain_events_seq" CHECK ("locationSeq" >= 1);
ALTER TABLE "sync_cursors" ADD CONSTRAINT "sync_cursors_stream" CHECK ("stream" IN ('journal', 'audit'));
ALTER TABLE "sync_cursors" ADD CONSTRAINT "sync_cursors_seq" CHECK ("lastSeq" >= 0);
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_stream" CHECK ("stream" IN ('journal', 'audit'));
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_resolved" CHECK (("resolvedAt" IS NULL) = ("resolvedBy" IS NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_status" CHECK ("status" IN ('OPEN', 'CANCELLED', 'MERGED'));
ALTER TABLE "orders" ADD CONSTRAINT "orders_service_type" CHECK ("serviceType" IN ('TABLE', 'COUNTER', 'TAKEAWAY'));

-- Angenommene Befehle sind unveränderlich (OFF-005, DB-011)
CREATE TRIGGER "domain_events_append_only" BEFORE UPDATE OR DELETE ON "domain_events"
  FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER "domain_events_no_truncate" BEFORE TRUNCATE ON "domain_events"
  FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();

-- Rechte (SEC-014): Ereignisse nur anfügen; Cursor, Konflikte, Lebenszeichen und die Bestellsicht
-- werden fortgeschrieben, nie gelöscht.
GRANT SELECT, INSERT ON "domain_events" TO boho_app;
GRANT SELECT, INSERT, UPDATE ON "master_data_versions", "sync_cursors", "sync_conflicts", "bridge_heartbeats", "orders" TO boho_app;
GRANT SELECT ON "master_data_versions", "domain_events", "sync_cursors", "sync_conflicts", "bridge_heartbeats", "orders" TO boho_report;

-- Mandantentrennung (SEC-024)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['master_data_versions','domain_events','sync_cursors','sync_conflicts','bridge_heartbeats','orders']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
