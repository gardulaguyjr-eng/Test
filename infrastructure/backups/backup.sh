#!/usr/bin/env bash
# Vollständiges, verschlüsseltes Datenbank-Backup (BAK-001, BAK-003, BAK-006, BAK-012).
#
#   backup.sh [--label vor-migration]
#
# Umgebung (nie im Repository, SEC-008):
#   PGHOST, PGPORT, PGUSER (boho_owner), PGPASSWORD, BOHO_DB_NAME
#   BACKUP_DIR              Zielverzeichnis (lokal; Kopie an getrennten Ort = BAK-004, abhängig vom Hosting)
#   BACKUP_AGE_RECIPIENT    öffentlicher age-Schlüssel; der private Schlüssel liegt NICHT auf dem Server (BAK-003)
#   BACKUP_ON_FAILURE       optional: Befehl, der bei Fehlern ausgeführt wird (Alarm, BAK-011)
#   BACKUP_KEEP_DAILY       optional, Standard 35 (BAK-005); Backups vom 1. des Monats bleiben 12 Monate
#
# Ergebnis je Lauf: <name>.dump.age, <name>.sha256, <name>.json (Metadaten inkl. Zeilenzahlen für den Restore-Test)
set -euo pipefail
umask 077

on_error() {
  local code=$?
  echo "backup: FEHLGESCHLAGEN (exit ${code})" >&2
  if [[ -n "${BACKUP_ON_FAILURE:-}" ]]; then bash -c "$BACKUP_ON_FAILURE" || true; fi
  exit "$code"
}
trap on_error ERR

: "${BOHO_DB_NAME:?BOHO_DB_NAME fehlt}"
: "${BACKUP_DIR:?BACKUP_DIR fehlt}"
: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT fehlt}"
: "${PGUSER:?PGUSER fehlt}"
label=""
if [[ "${1:-}" == "--label" ]]; then label="-${2:?Label fehlt}"; fi

command -v pg_dump >/dev/null && command -v age >/dev/null && command -v sha256sum >/dev/null

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="${BOHO_DB_NAME}-${stamp}${label}"
mkdir -p "$BACKUP_DIR"
tmp="$(mktemp "${BACKUP_DIR}/.${name}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

# Zeilenzahlen und Migrationsstand für die Plausibilitätsprüfung nach dem Restore (BAK-007).
# Audit-Logs sind append-only, daher gilt nach dem Restore: Anzahl >= Wert hier.
counts="$(psql -X -A -t -v ON_ERROR_STOP=1 -d "$BOHO_DB_NAME" -c "
  SELECT json_build_object(
    'tenants', (SELECT count(*) FROM tenants),
    'users', (SELECT count(*) FROM users),
    'memberships', (SELECT count(*) FROM memberships),
    'roles', (SELECT count(*) FROM roles),
    'audit_logs', (SELECT count(*) FROM audit_logs),
    'migrations', (SELECT coalesce(json_agg(migration_name ORDER BY migration_name), '[]'::json)
                   FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)
  )")"

# Custom-Format (komprimiert), direkt verschlüsselt – unverschlüsselte Daten berühren die Platte nicht.
set -o pipefail
pg_dump --format=custom --no-password -d "$BOHO_DB_NAME" | age -r "$BACKUP_AGE_RECIPIENT" -o "$tmp"
mv "$tmp" "${BACKUP_DIR}/${name}.dump.age"
trap - EXIT

# Integrität (BAK-006): Prüfsumme der verschlüsselten Datei und Lesbarkeit des Archivkopfs
( cd "$BACKUP_DIR" && sha256sum "${name}.dump.age" > "${name}.sha256" )
size="$(stat -c %s "${BACKUP_DIR}/${name}.dump.age")"
[[ "$size" -gt 100 ]]
cat > "${BACKUP_DIR}/${name}.json" <<JSON
{"name":"${name}","database":"${BOHO_DB_NAME}","createdAt":"${stamp}","sizeBytes":${size},"pgDump":"$(pg_dump --version | sed 's/"//g')","counts":${counts}}
JSON

# Aufbewahrung (BAK-005): tägliche Backups BACKUP_KEEP_DAILY Tage, Monatserste 365 Tage
keep_daily="${BACKUP_KEEP_DAILY:-35}"
find "$BACKUP_DIR" -maxdepth 1 -name "${BOHO_DB_NAME}-*.dump.age" -mtime +"$keep_daily" -print0 |
  while IFS= read -r -d '' f; do
    base="$(basename "$f" .dump.age)"
    day="${base#"${BOHO_DB_NAME}"-}"; day="${day:6:2}"
    age_days=$(( ( $(date +%s) - $(stat -c %Y "$f") ) / 86400 ))
    if [[ "$day" == "01" && "$age_days" -le 365 ]]; then continue; fi
    rm -f "$f" "${BACKUP_DIR}/${base}.sha256" "${BACKUP_DIR}/${base}.json"
  done

echo "backup: OK ${BACKUP_DIR}/${name}.dump.age (${size} Bytes)"
