#!/usr/bin/env bash
# Legt die getrennten Datenbankrollen an (SEC-014, SEC-025). Läuft einmalig beim ersten
# Start des Postgres-Containers bzw. in CI über psql. Passwörter kommen ausschließlich
# aus Umgebungsvariablen (SEC-008), nie aus dem Repository.
#
#   boho_owner  – Eigentümer der Datenbank, führt Migrationen aus (DDL), darf Test-DBs anlegen
#   boho_app    – Anwendung: DML, Row-Level-Security erzwungen, kein UPDATE/DELETE auf append-only
#   boho_system – Anmeldung/Plattform: mandantenübergreifend (BYPASSRLS), nur in Auth/Plattform-Code
#   boho_report – Berichte: nur lesend, Row-Level-Security erzwungen
set -euo pipefail

: "${BOHO_OWNER_PASSWORD:?BOHO_OWNER_PASSWORD fehlt}"
: "${BOHO_APP_PASSWORD:?BOHO_APP_PASSWORD fehlt}"
: "${BOHO_SYSTEM_PASSWORD:?BOHO_SYSTEM_PASSWORD fehlt}"
: "${BOHO_REPORT_PASSWORD:?BOHO_REPORT_PASSWORD fehlt}"
BOHO_DB_NAME="${BOHO_DB_NAME:-boho}"

psql -v ON_ERROR_STOP=1 \
  --username "${POSTGRES_USER:-postgres}" --dbname "${POSTGRES_DB:-postgres}" \
  -v owner_pw="$BOHO_OWNER_PASSWORD" -v app_pw="$BOHO_APP_PASSWORD" \
  -v system_pw="$BOHO_SYSTEM_PASSWORD" -v report_pw="$BOHO_REPORT_PASSWORD" \
  -v dbname="$BOHO_DB_NAME" <<'SQL'
SELECT format('CREATE ROLE boho_owner LOGIN CREATEDB NOSUPERUSER NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'owner_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'boho_owner') \gexec
SELECT format('CREATE ROLE boho_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'app_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'boho_app') \gexec
SELECT format('CREATE ROLE boho_system LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD %L', :'system_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'boho_system') \gexec
SELECT format('CREATE ROLE boho_report LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'report_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'boho_report') \gexec
SELECT format('CREATE DATABASE %I OWNER boho_owner', :'dbname')
  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'dbname') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'dbname') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO boho_app, boho_system, boho_report', :'dbname') \gexec
SQL


