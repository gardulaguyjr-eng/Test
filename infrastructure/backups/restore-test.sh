#!/usr/bin/env bash
# Wiederherstellungstest (BAK-007, TST-015, Szenario 13): Backup prüfen, entschlüsseln,
# in eine NEUE, isolierte Datenbank einspielen und plausibilisieren. Ein Backup gilt erst
# als funktionsfähig, wenn dieser Test erfolgreich war.
#
#   restore-test.sh <backup.dump.age> [--keep]
#
# Umgebung: PGHOST, PGPORT, PGUSER (Rolle mit CREATEDB), PGPASSWORD
#           BACKUP_AGE_IDENTITY   Datei mit dem privaten age-Schlüssel (nur in der Restore-Umgebung)
#           RESTORE_DB_NAME       optional, Standard boho_restore_test_<Zeit>
#           BACKUP_ON_FAILURE     optional: Alarmbefehl (BAK-011)
set -euo pipefail
umask 077

on_error() {
  local code=$?
  echo "restore-test: FEHLGESCHLAGEN (exit ${code})" >&2
  if [[ -n "${BACKUP_ON_FAILURE:-}" ]]; then bash -c "$BACKUP_ON_FAILURE" || true; fi
  exit "$code"
}
trap on_error ERR

file="${1:?Backup-Datei fehlt}"
keep="${2:-}"
: "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY fehlt}"
dir="$(cd "$(dirname "$file")" && pwd)"
base="$(basename "$file" .dump.age)"
target="${RESTORE_DB_NAME:-boho_restore_test_$(date -u +%Y%m%d%H%M%S)}"
[[ "$target" =~ ^boho_(restore|test)_[a-z0-9_]+$ ]] || { echo "restore-test: Zieldatenbank muss boho_restore_* oder boho_test_* heißen" >&2; exit 2; }

# 1. Prüfsumme (BAK-006)
( cd "$dir" && sha256sum --quiet -c "${base}.sha256" )

# 2. Entschlüsseln und Archiv lesbar? (pg_restore --list)
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
age -d -i "$BACKUP_AGE_IDENTITY" -o "$tmp/db.dump" "$file"
pg_restore --list "$tmp/db.dump" > /dev/null

# 3. Einspielen in eine neue Datenbank (Rollen müssen auf dem Zielserver existieren: 10-init-roles.sh)
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE \"${target}\"" > /dev/null
pg_restore --exit-on-error --no-password -d "$target" "$tmp/db.dump"

# 4. Plausibilität gegen die Metadaten des Backups
expected="$(cat "${dir}/${base}.json")"
actual="$(psql -X -A -t -v ON_ERROR_STOP=1 -d "$target" -c "
  SELECT json_build_object(
    'tenants', (SELECT count(*) FROM tenants), 'users', (SELECT count(*) FROM users),
    'memberships', (SELECT count(*) FROM memberships), 'roles', (SELECT count(*) FROM roles),
    'audit_logs', (SELECT count(*) FROM audit_logs),
    'migrations', (SELECT coalesce(json_agg(migration_name ORDER BY migration_name), '[]'::json)
                   FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL))")"
node -e '
  const exp = JSON.parse(process.argv[1]).counts, act = JSON.parse(process.argv[2]);
  const errors = [];
  for (const k of ["tenants", "users", "memberships", "roles"]) if (act[k] !== exp[k]) errors.push(`${k}: erwartet ${exp[k]}, gefunden ${act[k]}`);
  if (act.audit_logs < exp.audit_logs) errors.push(`audit_logs: erwartet >= ${exp.audit_logs}, gefunden ${act.audit_logs}`);
  if (JSON.stringify(act.migrations) !== JSON.stringify(exp.migrations)) errors.push("Migrationsstand weicht ab");
  if (exp.tenants < 1) errors.push("Backup enthält keine Mandanten");
  if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
  console.log(`restore-test: Plausibilität OK (${JSON.stringify({ ...act, migrations: act.migrations.length })})`);
' "$expected" "$actual"

if [[ "$keep" != "--keep" ]]; then
  psql -X -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE \"${target}\" WITH (FORCE)" > /dev/null
fi
echo "restore-test: OK ${file} -> ${target}$([[ "$keep" == "--keep" ]] && echo ' (behalten)')"
