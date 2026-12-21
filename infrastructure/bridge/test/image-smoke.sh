#!/usr/bin/env bash
# [TST-052] [OPS-007] [OPS-008] [SEC-003] Rauchtest des Bridge-Images: startet den Container so eingeschränkt wie
# compose.yml (schreibgeschützt, ohne Capabilities) mit TLS und fiktiven Stammdaten und prüft
# Selbstprüfung (healthy), Kassen-App mit CSP, Metriken mit Token und die erste Sicherung.
#   bash infrastructure/bridge/test/image-smoke.sh boho-os-bridge:ci
set -euo pipefail
IMAGE="${1:?Image fehlt}"
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
W="$(mktemp -d)"
NAME="boho-bridge-smoke-$$"
PORT="${SMOKE_PORT:-18443}"
TOKEN="$(openssl rand -hex 24)"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$W"; }
trap cleanup EXIT
fail() { echo "image-smoke: $*" >&2; docker logs "$NAME" 2>&1 | tail -20 >&2 || true; exit 1; }

mkdir -p "$W/tls" "$W/data" "$W/backup"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 2 -subj "/CN=smoke-ca" \
  -addext "basicConstraints=critical,CA:TRUE" -keyout "$W/tls/ca.key" -out "$W/tls/ca.crt" 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=localhost" -keyout "$W/tls/server.key" -out "$W/tls/s.csr" 2>/dev/null
printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\n' > "$W/tls/ext"
openssl x509 -req -in "$W/tls/s.csr" -CA "$W/tls/ca.crt" -CAkey "$W/tls/ca.key" -CAcreateserial -days 2 -extfile "$W/tls/ext" -out "$W/tls/server.crt" 2>/dev/null
pnpm --dir "$REPO/apps/local-bridge" --silent test:master-data "$W/md.json"
# der Container läuft als UID 1000; im Test genügt Lesezugriff für alle
chmod 644 "$W/tls/server.key" "$W/md.json"
chmod 777 "$W/data" "$W/backup"

docker run -d --name "$NAME" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true -p "127.0.0.1:$PORT:8443" \
  -e BRIDGE_ENV=development -e BRIDGE_TENANT_ID=0190f3a0-0000-7000-8000-000000000001 -e BRIDGE_LOCATION_ID=0190f3a0-0000-7000-8000-000000000002 \
  -e BRIDGE_TLS_CERT_FILE=/etc/boho/tls/server.crt -e BRIDGE_TLS_KEY_FILE=/etc/boho/tls/server.key -e BRIDGE_TLS_CA_FILE=/etc/boho/tls/ca.crt \
  -e BRIDGE_MASTER_DATA_FILE=/etc/boho/md.json -e BRIDGE_METRICS_TOKEN="$TOKEN" \
  -v "$W/tls/server.crt:/etc/boho/tls/server.crt:ro" -v "$W/tls/server.key:/etc/boho/tls/server.key:ro" -v "$W/tls/ca.crt:/etc/boho/tls/ca.crt:ro" \
  -v "$W/md.json:/etc/boho/md.json:ro" -v "$W/data:/var/lib/boho/data" -v "$W/backup:/var/lib/boho/backup" "$IMAGE" >/dev/null

for _ in $(seq 1 40); do
  [[ "$(docker inspect --format '{{.State.Health.Status}}' "$NAME")" == "healthy" ]] && break
  sleep 2
done
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$NAME")" == "healthy" ]] || fail "Container wird nicht healthy"
c() { curl --silent --show-error --cacert "$W/tls/ca.crt" "$@"; }
c "https://localhost:$PORT/lan/v1/health" | grep -q '"ready":true' || fail "health meldet nicht ready"
c -D - -o /dev/null "https://localhost:$PORT/" | grep -qi "content-security-policy: default-src 'none'" || fail "Kassen-App ohne CSP"
c -o /dev/null -w '%{http_code}' "https://localhost:$PORT/lan/v1/metrics" | grep -q 401 || fail "Metriken ohne Token erreichbar"
c -H "Authorization: Bearer $TOKEN" "https://localhost:$PORT/lan/v1/metrics" | grep -q '^boho_bridge_ready 1$' || fail "Metriken fehlen"
# versionierte Auslieferung der Kassen-App (OPS-008): Version des Images ist abrufbar
[[ -z "${EXPECT_VERSION:-}" ]] || [[ "$(c "https://localhost:$PORT/version.txt")" == "$EXPECT_VERSION" ]] || fail "Version der Kassen-App stimmt nicht"
ls "$W/backup" | grep -qE '^bridge-[0-9T]+Z\.db$' || fail "keine Sicherung beim Start"
[[ "$(ls "$W/backup" | wc -l)" -eq 2 ]] || fail "unerwartete Dateien im Sicherungsverzeichnis: $(ls "$W/backup")"
echo "image-smoke: alle Prüfungen bestanden"
