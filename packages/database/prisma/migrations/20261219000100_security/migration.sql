BEGIN;

-- BOHO OS Phase 1 – Sicherheitsmigration
-- Rollenrechte (SEC-014, SEC-025), Row-Level-Security (DB-015, SEC-024),
-- append-only (DB-007, AUD-002), fachliche CHECK-Regeln.
-- Läuft als boho_owner. Die Rollen legt infrastructure/docker/postgres/10-init-roles.sh an.

-- ---------------------------------------------------------------------------
-- 1. Schema-Rechte: niemand außer dem Eigentümer legt Objekte an
-- ---------------------------------------------------------------------------
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO boho_app, boho_system, boho_report;

-- ---------------------------------------------------------------------------
-- 2. Fachliche Prüfregeln
-- ---------------------------------------------------------------------------
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_one_principal"
  CHECK (num_nonnulls("membershipId", "employeeId") = 1);
ALTER TABLE "locations" ADD CONSTRAINT "locations_cutoff_format"
  CHECK ("businessDayCutoff" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase" CHECK ("email" = lower("email"));
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_slug_format" CHECK ("slug" ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$');
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_seq_positive" CHECK ("seq" > 0);
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_principal" CHECK (
  ("kind" = 'WEB' AND "userId" IS NOT NULL AND "tenantId" IS NOT NULL) OR
  ("kind" = 'PLATFORM' AND "userId" IS NOT NULL AND "tenantId" IS NULL) OR
  ("kind" = 'EMPLOYEE' AND "employeeId" IS NOT NULL AND "deviceId" IS NOT NULL AND "tenantId" IS NOT NULL)
);
-- Eine Rollenzuweisung je Person, Rolle und Standort (NULL = alle Standorte)
CREATE UNIQUE INDEX "role_assignments_unique" ON "role_assignments"
  ("tenantId", "roleId", COALESCE("membershipId", "employeeId"), COALESCE("locationId", '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------------------------------------------------------------------------
-- 3. Mandantenkontext: wird je Transaktion mit set_config('app.tenant_id', …, true) gesetzt
-- ---------------------------------------------------------------------------
CREATE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app_current_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_current_tenant() TO boho_app, boho_system, boho_report;

-- ---------------------------------------------------------------------------
-- 4. Append-only: Änderungen und Löschungen werden für jede Rolle abgelehnt
-- ---------------------------------------------------------------------------
CREATE FUNCTION boho_reject_modification() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION 'append-only table %: % not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
REVOKE ALL ON FUNCTION boho_reject_modification() FROM PUBLIC;

CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER "settings_append_only" BEFORE UPDATE OR DELETE ON "settings"
  FOR EACH ROW EXECUTE FUNCTION boho_reject_modification();
CREATE TRIGGER "settings_no_truncate" BEFORE TRUNCATE ON "settings"
  FOR EACH STATEMENT EXECUTE FUNCTION boho_reject_modification();

-- ---------------------------------------------------------------------------
-- 5. Tabellenrechte (minimale Rechte, keine Standardrechte für neue Tabellen)
-- ---------------------------------------------------------------------------
-- boho_app: Anwendung im Mandantenkontext
GRANT SELECT, UPDATE ON "tenants" TO boho_app;
GRANT SELECT, INSERT, UPDATE ON "locations", "memberships", "employees", "roles",
  "devices", "device_pairing_codes", "sessions" TO boho_app;
GRANT SELECT, INSERT, DELETE ON "role_permissions", "role_assignments" TO boho_app;
GRANT SELECT, INSERT ON "audit_logs", "settings" TO boho_app;
-- Benutzer: anlegen und nur ausgewählte Spalten ändern (Entsperren, Sprache);
-- Passwort, 2FA und Plattformrechte ändert ausschließlich der Anmeldedienst (boho_system).
GRANT SELECT ("id", "email", "status", "locale", "lockedUntil", "failedLoginCount", "totpEnabledAt",
  "createdAt", "updatedAt", "version", "archivedAt") ON "users" TO boho_app;
-- INSERT auf alle Spalten (Prisma setzt Standardwerte explizit); die RLS-Policy "users_insert"
-- erzwingt sichere Startwerte (kein Plattformrecht, keine 2FA-Daten, keine Sperre).
GRANT INSERT ON "users" TO boho_app;
GRANT UPDATE ("lockedUntil", "failedLoginCount", "locale", "updatedAt", "updatedBy", "version") ON "users" TO boho_app;
-- recovery_codes, password_reset_tokens: kein Zugriff für boho_app

-- boho_system: Anmeldung, Token-Prüfung, Plattformverwaltung (mandantenübergreifend, BYPASSRLS)
GRANT SELECT, INSERT, UPDATE ON "tenants", "locations", "users", "memberships", "employees", "roles",
  "devices", "device_pairing_codes", "sessions", "recovery_codes", "password_reset_tokens" TO boho_system;
GRANT SELECT, INSERT, DELETE ON "role_permissions", "role_assignments" TO boho_system;
GRANT SELECT, INSERT ON "audit_logs", "settings" TO boho_system;

-- boho_report: nur lesend, ohne Anmeldedaten
GRANT SELECT ON "tenants", "locations", "memberships", "roles", "role_permissions", "role_assignments",
  "devices", "audit_logs", "settings" TO boho_report;
GRANT SELECT ("id", "tenantId", "displayName", "membershipId", "active", "createdAt", "updatedAt", "archivedAt")
  ON "employees" TO boho_report;

-- ---------------------------------------------------------------------------
-- 6. Row-Level-Security
-- ---------------------------------------------------------------------------
-- Hinweis: RLS wirkt für boho_app und boho_report. boho_system umgeht RLS bewusst (BYPASSRLS)
-- und darf nur im Anmelde-/Plattformcode verwendet werden (automatischer Test in apps/api).
-- Kein FORCE: Der Eigentümer boho_owner wird nur für Migrationen verwendet (DECISION_LOG DEC-041).

ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_self" ON "tenants" FOR ALL TO boho_app, boho_report
  USING ("id" = app_current_tenant()) WITH CHECK ("id" = app_current_tenant());

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_member_read" ON "users" FOR SELECT TO boho_app, boho_report
  USING (EXISTS (SELECT 1 FROM "memberships" m WHERE m."userId" = "users"."id" AND m."tenantId" = app_current_tenant()));
CREATE POLICY "users_member_update" ON "users" FOR UPDATE TO boho_app
  USING (EXISTS (SELECT 1 FROM "memberships" m WHERE m."userId" = "users"."id" AND m."tenantId" = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM "memberships" m WHERE m."userId" = "users"."id" AND m."tenantId" = app_current_tenant()));
-- Anlegen ist erlaubt, sichtbar wird der Benutzer erst mit einer Mitgliedschaft im eigenen Mandanten.
CREATE POLICY "users_insert" ON "users" FOR INSERT TO boho_app
  WITH CHECK (
    app_current_tenant() IS NOT NULL
    AND NOT "isPlatformAdmin"
    AND "status" = 'ACTIVE'
    AND "totpSecretEnc" IS NULL AND "totpEnabledAt" IS NULL AND "totpLastStep" IS NULL
    AND "lockedUntil" IS NULL AND "failedLoginCount" = 0 AND "lockCount" = 0
    AND "archivedAt" IS NULL
  );

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['locations','memberships','employees','roles','role_permissions',
    'role_assignments','devices','device_pairing_codes','sessions','audit_logs','settings']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO boho_app, boho_report '
      'USING ("tenantId" = app_current_tenant()) WITH CHECK ("tenantId" = app_current_tenant())', t);
  END LOOP;
END $$;

COMMIT;
