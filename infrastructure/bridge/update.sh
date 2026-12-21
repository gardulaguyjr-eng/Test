#!/usr/bin/env bash
# Update der Local Bridge (OPS-007, Modul 2.11).
#
#   update.sh --image registry.example.com/boho/bridge@sha256:<digest> [--force-window]
#
# 1. nur im Wartungsfenster (update.conf, Europe/Luxembourg), außer mit --force-window (Notfall, wird protokolliert)
# 2. nur Images mit Digest; Signaturprüfung mit cosign gegen /etc/boho/bridge/cosign.pub (Pflicht)
# 3. Bridge geordnet stoppen, Datenbank als pre-update-<Zeit>.db sichern (Regel 32: vor Migration ein Backup)
# 4. neue Version starten und auf die Selbstprüfung warten (`ready` in /lan/v1/health → Container „healthy“)
# 5. bei Fehlschlag: Datenbank der fehlgeschlagenen Version als failed-<Zeit>.db aufbewahren (nie löschen),
#    gesicherte Datenbank zurückspielen, Vorversion starten; Exit-Code 2
#
# Umgebung (nur für Tests): BOHO_ROOT, DOCKER, COSIGN, BOHO_HEALTH_TIMEOUT, BOHO_NOW (HHMM statt Uhrzeit).
set -euo pipefail
umask 077

ROOT="${BOHO_ROOT:-}"
DOCKER="${DOCKER:-docker}"
COSIGN="${COSIGN:-cosign}"
HEALTH_TIMEOUT="${BOHO_HEALTH_TIMEOUT:-180}"
ETC="$ROOT/etc/boho/bridge"
CONTAINER=boho-bridge-bridge-1

die() { echo "update: $*" >&2; exit 1; }
log() { echo "update: $*"; logger -t boho-bridge-update -- "$*" 2>/dev/null || true; }

image="" force=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --image) image="${2:-}"; shift 2 ;;
    --force-window) force=1; shift ;;
    *) die "unbekannte Option: $1" ;;
  esac
done

[[ -f "$ETC/bridge.env" && -f "$ETC/image" && -f "$ETC/paths.env" ]] || die "keine Installation gefunden ($ETC)"
[[ "$image" =~ ^[a-z0-9./:_-]+@sha256:[0-9a-f]{64}$ ]] || die "--image muss mit Digest angegeben werden (…@sha256:…)"
current="$(cat "$ETC/image")"
[[ "$image" == "$current" ]] && { log "Version läuft bereits"; exit 0; }
# shellcheck disable=SC1091
source "$ETC/paths.env"
[[ -f "$ETC/update.conf" ]] && source "$ETC/update.conf"

# ---------------------------------------------------------------- 1. Wartungsfenster
window="${BOHO_MAINTENANCE_WINDOW:-}"
[[ "$window" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die "BOHO_MAINTENANCE_WINDOW fehlt oder ist ungültig (HH:MM-HH:MM)"
now="${BOHO_NOW:-$(TZ=Europe/Luxembourg date +%H%M)}"
from="${window:0:2}${window:3:2}" to="${window:6:2}${window:9:2}"
in_window() {
  if [[ "$from" < "$to" || "$from" == "$to" ]]; then [[ ! "$now" < "$from" && "$now" < "$to" ]]
  else [[ ! "$now" < "$from" || "$now" < "$to" ]]; fi # Fenster über Mitternacht
}
if ! in_window; then
  [[ $force -eq 1 ]] || die "außerhalb des Wartungsfensters $window (jetzt ${now:0:2}:${now:2:2}); Notfall: --force-window"
  log "WARNUNG: Update außerhalb des Wartungsfensters erzwungen"
fi

# ---------------------------------------------------------------- 2. Signatur
[[ -f "$ETC/cosign.pub" ]] || die "kein Signaturschlüssel ($ETC/cosign.pub): unsignierte Images werden nicht installiert"
"$COSIGN" verify --key "$ETC/cosign.pub" "$image" >/dev/null || die "Signaturprüfung fehlgeschlagen: $image"
log "Signatur geprüft: $image"

compose() { BOHO_BRIDGE_IMAGE="$1" "$DOCKER" compose --env-file "$ETC/paths.env" -f "$ETC/compose.yml" "${@:2}"; }
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) state
  while (( SECONDS < deadline )); do
    state="$("$DOCKER" inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || true)"
    [[ "$state" == "healthy" ]] && return 0
    [[ "$state" == "unhealthy" ]] && return 1
    sleep 3
  done
  return 1
}

compose "$image" pull --quiet

# ---------------------------------------------------------------- 3. geordnet stoppen und sichern
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
db="$BOHO_DATA_DIR/bridge.db"
pre="$BOHO_BACKUP_DIR/pre-update-$stamp.db"
log "stoppe Bridge (geordnet) und sichere Datenbank"
compose "$current" stop
if [[ -f "$db" ]]; then
  # nach geordnetem Stopp ist die Datenbank geschlossen und das WAL eingearbeitet
  cp -p "$db" "$pre"
  sha256sum "$pre" > "$pre.sha256"
fi

# ---------------------------------------------------------------- 4. neue Version
printf '%s\n' "$current" > "$ETC/image.previous"
printf '%s\n' "$image" > "$ETC/image"
compose "$image" up -d
if wait_healthy; then
  log "Update erfolgreich: $image"
  exit 0
fi

# ---------------------------------------------------------------- 5. Rückkehr zur Vorversion
log "FEHLER: neue Version meldet nicht bereit – kehre zu $current zurück"
compose "$image" stop || true
if [[ -f "$pre" ]]; then
  [[ -f "$db" ]] && cp -p "$db" "$BOHO_BACKUP_DIR/failed-$stamp.db"
  cp -p "$pre" "$db"
  rm -f "$db-wal" "$db-shm"
fi
printf '%s\n' "$current" > "$ETC/image"
compose "$current" up -d
if wait_healthy; then
  log "Vorversion läuft wieder: $current"
else
  log "KRITISCH: auch die Vorversion meldet nicht bereit – Notfallanleitung docs/operations/bridge-installation.md"
fi
exit 2
