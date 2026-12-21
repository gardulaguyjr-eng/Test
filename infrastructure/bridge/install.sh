#!/usr/bin/env bash
# Installation der Local Bridge im Restaurant (OPS-015, AUTH-011, SEC-003, Modul 2.11).
#
#   install.sh --cloud-url https://api.example.com/api/v1 --code ABCD-1234 \
#              --image registry.example.com/boho/bridge@sha256:<digest> \
#              --hostname bridge.boho.lan --ip 192.168.1.10 [--ip …] \
#              [--env production|staging] [--backup-dir /srv/boho-backup] [--no-start]
#
# Ablauf: Gerätschlüssel erzeugen → mit Kopplungscode (Typ BRIDGE, im Backoffice erzeugt) an den Standort
# koppeln → lokale CA und Serverzertifikat für das LAN erzeugen → Konfiguration und Compose-Datei
# schreiben → Container starten und auf die Selbstprüfung warten.
#
# Geheimnisse (privater Geräteschlüssel, CA-Schlüssel, Metrik-Token) entstehen nur auf diesem Rechner,
# werden nie ausgegeben und gehören nie in Git (SEC-008). Ein zweiter Aufruf überschreibt nichts:
# eine bestehende Installation wird abgelehnt.
#
# Umgebung (nur für Tests): BOHO_ROOT (Präfix statt /), DOCKER, CURL (Befehle), BOHO_HEALTH_TIMEOUT.
set -euo pipefail
umask 077

ROOT="${BOHO_ROOT:-}"
DOCKER="${DOCKER:-docker}"
CURL="${CURL:-curl}"
HEALTH_TIMEOUT="${BOHO_HEALTH_TIMEOUT:-180}"
ETC="$ROOT/etc/boho/bridge"
DATA="$ROOT/var/lib/boho/data"
CONTAINER_UID=1000 # Benutzer „node“ im Image

die() { echo "install: $*" >&2; exit 1; }
log() { echo "install: $*"; }

cloud_url="" code="" image="" hostname="" env="production" backup_dir="$ROOT/srv/boho-backup" start=1
ips=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --cloud-url) cloud_url="${2:-}"; shift 2 ;;
    --code) code="${2:-}"; shift 2 ;;
    --image) image="${2:-}"; shift 2 ;;
    --hostname) hostname="${2:-}"; shift 2 ;;
    --ip) ips+=("${2:-}"); shift 2 ;;
    --env) env="${2:-}"; shift 2 ;;
    --backup-dir) backup_dir="${2:-}"; shift 2 ;;
    --no-start) start=0; shift ;;
    *) die "unbekannte Option: $1" ;;
  esac
done

# ---------------------------------------------------------------- Eingaben prüfen (SEC-001, SEC-012)
[[ "$cloud_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._/-]*)?$ ]] || die "--cloud-url muss eine HTTPS-URL sein"
cloud_url="${cloud_url%/}"
[[ "$code" =~ ^[A-Za-z0-9-]{4,20}$ ]] || die "--code fehlt oder ist ungültig"
[[ "$env" == "production" || "$env" == "staging" ]] || die "--env muss production oder staging sein"
[[ "$image" =~ ^[a-z0-9./:_-]+@sha256:[0-9a-f]{64}$ ]] || die "--image muss mit Digest angegeben werden (…@sha256:…), damit genau das geprüfte Image läuft (OPS-007)"
[[ "$hostname" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$ ]] || die "--hostname fehlt oder ist ungültig"
[[ ${#ips[@]} -gt 0 ]] || die "mindestens eine --ip der Bridge im Restaurant-LAN angeben"
for ip in "${ips[@]}"; do [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || die "ungültige IP: $ip"; done
[[ -e "$ETC/bridge.env" ]] && die "es gibt bereits eine Installation ($ETC/bridge.env); für ein Update update.sh verwenden"
command -v openssl >/dev/null || die "openssl fehlt"
[[ -z "$ROOT" && $EUID -ne 0 ]] && die "als root ausführen"

mkdir -p "$ETC/tls" "$DATA" "$backup_dir"
chmod 700 "$ETC" "$ETC/tls"

# ---------------------------------------------------------------- Gerätschlüssel und Kopplung (AUTH-011)
log "erzeuge Gerätschlüssel (Ed25519)"
openssl genpkey -algorithm ed25519 -out "$ETC/device.key"
openssl pkey -in "$ETC/device.key" -pubout -out "$ETC/device.pub"

log "kopple Bridge mit Kopplungscode"
body="$(printf '{"code":"%s","publicKeyPem":"%s","appVersion":"install"}' "$code" "$(awk 'BEGIN{ORS="\\n"} {print}' "$ETC/device.pub")")"
response="$("$CURL" --silent --show-error --fail-with-body --max-time 30 -X POST -H 'Content-Type: application/json' --data-binary "$body" "$cloud_url/devices/pair")" || {
  rm -f "$ETC/device.key" "$ETC/device.pub"
  die "Kopplung fehlgeschlagen (Code abgelaufen, schon benutzt oder Cloud nicht erreichbar)"
}
uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
field() { printf '%s' "$response" | grep -oE "\"$1\"[[:space:]]*:[[:space:]]*\"$uuid\"" | grep -oE "$uuid" | head -1; }
device_id="$(field deviceId)" tenant_id="$(field tenantId)" location_id="$(field locationId)"
[[ -n "$device_id" && -n "$tenant_id" && -n "$location_id" ]] || { rm -f "$ETC/device.key" "$ETC/device.pub"; die "unerwartete Antwort der Cloud"; }
log "gekoppelt: Gerät $device_id, Standort $location_id"

# ---------------------------------------------------------------- Lokale CA und Serverzertifikat (SEC-003)
# Eigene CA je Standort (10 Jahre), Serverzertifikat 825 Tage (Höchstdauer, die Apple-Geräte annehmen).
# Die Tablets vertrauen nur dieser CA (Profil über MDM, siehe docs/operations/bridge-installation.md).
log "erzeuge lokale CA und Serverzertifikat für $hostname"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 \
  -subj "/CN=BOHO OS Bridge CA $location_id" \
  -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" \
  -keyout "$ETC/tls/ca.key" -out "$ETC/tls/ca.crt" 2>/dev/null
san="DNS:$hostname"
for ip in "${ips[@]}"; do san="$san,IP:$ip"; done
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=$hostname" \
  -keyout "$ETC/tls/server.key" -out "$ETC/tls/server.csr" 2>/dev/null
printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=%s\n' "$san" > "$ETC/tls/server.ext"
openssl x509 -req -in "$ETC/tls/server.csr" -CA "$ETC/tls/ca.crt" -CAkey "$ETC/tls/ca.key" -CAcreateserial \
  -days 825 -sha256 -extfile "$ETC/tls/server.ext" -out "$ETC/tls/server.crt" 2>/dev/null
rm -f "$ETC/tls/server.csr" "$ETC/tls/server.ext"
# Der CA-Schlüssel wird nach der Installation nicht mehr gebraucht: auf einen Datenträger außerhalb der
# Bridge sichern und hier löschen (Anleitung). Bis dahin nur root lesbar.

# ---------------------------------------------------------------- Konfiguration
metrics_token="$(openssl rand -hex 32)"
cat > "$ETC/bridge.env" <<ENV
# Erzeugt von install.sh am $(date -u +%Y-%m-%dT%H:%M:%SZ). Enthält Geheimnisse: nur root lesbar, nie in Git.
BRIDGE_ENV=$env
BRIDGE_TENANT_ID=$tenant_id
BRIDGE_LOCATION_ID=$location_id
BRIDGE_CLOUD_URL=$cloud_url
BRIDGE_DEVICE_ID=$device_id
BRIDGE_DEVICE_KEY_FILE=/etc/boho/device.key
BRIDGE_TLS_CERT_FILE=/etc/boho/tls/server.crt
BRIDGE_TLS_KEY_FILE=/etc/boho/tls/server.key
BRIDGE_TLS_CA_FILE=/etc/boho/tls/ca.crt
BRIDGE_METRICS_TOKEN=$metrics_token
ENV
cat > "$ETC/update.conf" <<CONF
# Wartungsfenster für Updates (Europe/Luxembourg, HH:MM-HH:MM), außerhalb des Service (OPS-007)
BOHO_MAINTENANCE_WINDOW=03:00-05:00
CONF
printf '%s\n' "$image" > "$ETC/image"
cat > "$ETC/compose.yml" <<'YAML'
# Erzeugt von install.sh. Image-Stand in ./image, Wechsel nur über update.sh.
name: boho-bridge
services:
  bridge:
    image: ${BOHO_BRIDGE_IMAGE:?}
    restart: unless-stopped
    env_file: ./bridge.env
    ports: ["8443:8443"]
    volumes:
      - ./device.key:/etc/boho/device.key:ro
      - ./tls/server.crt:/etc/boho/tls/server.crt:ro
      - ./tls/server.key:/etc/boho/tls/server.key:ro
      - ./tls/ca.crt:/etc/boho/tls/ca.crt:ro
      - ${BOHO_DATA_DIR:?}:/var/lib/boho/data
      - ${BOHO_BACKUP_DIR:?}:/var/lib/boho/backup
    read_only: true
    tmpfs: ["/tmp"]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    stop_grace_period: 30s
    logging:
      driver: local
      options: { max-size: "20m", max-file: "5" }
YAML
cat > "$ETC/paths.env" <<PATHS
BOHO_DATA_DIR=$DATA
BOHO_BACKUP_DIR=$backup_dir
PATHS

# Container läuft als „node“ (UID 1000): Lesezugriff auf Schlüssel, Schreibzugriff auf Daten und Sicherung
if [[ $EUID -eq 0 ]]; then
  chown "$CONTAINER_UID" "$ETC/device.key" "$ETC/tls/server.key"
  chown -R "$CONTAINER_UID" "$DATA" "$backup_dir"
fi
chmod 600 "$ETC/device.key" "$ETC/tls/server.key" "$ETC/tls/ca.key" "$ETC/bridge.env"
chmod 644 "$ETC/device.pub" "$ETC/tls/ca.crt" "$ETC/tls/server.crt"
chmod 700 "$DATA" "$backup_dir"

log "Konfiguration geschrieben nach $ETC"
log "Fingerabdruck der lokalen CA (für das MDM-Profil der Tablets):"
openssl x509 -in "$ETC/tls/ca.crt" -noout -fingerprint -sha256

[[ $start -eq 1 ]] || { log "fertig (ohne Start)"; exit 0; }

# ---------------------------------------------------------------- Start und Selbstprüfung (OPS-007)
compose() { BOHO_BRIDGE_IMAGE="$(cat "$ETC/image")" "$DOCKER" compose --env-file "$ETC/paths.env" -f "$ETC/compose.yml" "$@"; }
compose pull --quiet
compose up -d
log "warte auf Selbstprüfung (höchstens ${HEALTH_TIMEOUT}s)"
deadline=$((SECONDS + HEALTH_TIMEOUT))
while (( SECONDS < deadline )); do
  state="$("$DOCKER" inspect --format '{{.State.Health.Status}}' boho-bridge-bridge-1 2>/dev/null || true)"
  [[ "$state" == "healthy" ]] && { log "Bridge läuft und ist bereit"; exit 0; }
  sleep 3
done
die "Bridge meldet nach ${HEALTH_TIMEOUT}s nicht bereit; Protokoll: docker logs boho-bridge-bridge-1"
