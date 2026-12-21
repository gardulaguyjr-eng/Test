#!/usr/bin/env bash
# [TST-052] [OPS-007] [OPS-015] [OFF-024] Tests für install.sh und update.sh mit Ersatzbefehlen für docker, curl
# und cosign. Echte Schlüssel und Zertifikate werden mit openssl in einem Wegwerfverzeichnis erzeugt.
#   bash infrastructure/bridge/test/scripts.test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
pass=0 fail=0
ok() { pass=$((pass + 1)); echo "  ✓ $1"; }
ko() { fail=$((fail + 1)); echo "  ✗ $1" >&2; }
check() { local name="$1"; shift; if "$@"; then ok "$name"; else ko "$name"; fi; }

D1="registry.example.com/boho/bridge@sha256:$(printf 'a%.0s' {1..64})"
D2="registry.example.com/boho/bridge@sha256:$(printf 'b%.0s' {1..64})"
BAD="registry.example.com/boho/bad@sha256:$(printf 'c%.0s' {1..64})"

setup() {
  T="$(mktemp -d)"
  export BOHO_ROOT="$T/root" STATE="$T/state" BOHO_HEALTH_TIMEOUT=2
  mkdir -p "$STATE/bin" "$STATE/health" "$BOHO_ROOT"
  # curl: Kopplung beantworten, Aufruf protokollieren
  cat > "$STATE/bin/curl" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$STATE/curl.args"
[[ -f "$STATE/pair-fail" ]] && { echo '{"error":{"code":"PAIRING_CODE_INVALID"}}'; exit 22; }
echo '{"deviceId":"0190f3a0-0000-7000-8000-000000000301","tenantId":"0190f3a0-0000-7000-8000-000000000001","locationId":"0190f3a0-0000-7000-8000-000000000002"}'
SH
  # docker: compose-Aufrufe protokollieren, laufendes Image merken, Health aus Datei
  cat > "$STATE/bin/docker" <<'SH'
#!/usr/bin/env bash
if [[ "$1" == "compose" ]]; then
  # Pfade wie docker compose aus --env-file lesen
  prev=""; for a in "$@"; do [[ "$prev" == "--env-file" ]] && source "$a"; prev="$a"; done
  action="${*: -1}"; [[ "$action" == "-d" || "$action" == "--quiet" ]] && action="${*: -2:1}"
  echo "$action $BOHO_BRIDGE_IMAGE" >> "$STATE/docker.log"
  [[ "$action" == "up" ]] && echo "$BOHO_BRIDGE_IMAGE" > "$STATE/running"
  # neue Version schreibt in die Datenbank (z. B. Migration)
  [[ "$action" == "up" && -n "${BOHO_DATA_DIR:-}" ]] && echo "db-by-$(basename "$BOHO_BRIDGE_IMAGE" | cut -c1-20)" > "$BOHO_DATA_DIR/bridge.db"
  exit 0
fi
if [[ "$1" == "inspect" ]]; then
  img="$(cat "$STATE/running" 2>/dev/null)"; key="$(printf '%s' "$img" | sha256sum | cut -c1-16)"
  cat "$STATE/health/$key" 2>/dev/null || echo starting
  exit 0
fi
exit 1
SH
  cat > "$STATE/bin/cosign" <<'SH'
#!/usr/bin/env bash
[[ "${*: -1}" == *bad* ]] && exit 1
exit 0
SH
  chmod +x "$STATE/bin/"*
  export DOCKER="$STATE/bin/docker" CURL="$STATE/bin/curl" COSIGN="$STATE/bin/cosign"
}
health() { printf '%s' "$2" > "$STATE/health/$(printf '%s' "$1" | sha256sum | cut -c1-16)"; }
teardown() { rm -rf "$T"; }
install_ok() { bash "$SCRIPTS/install.sh" --cloud-url https://api.example.com/api/v1 --code DEMO-1234 --image "$D1" --hostname bridge.boho.lan --ip 192.0.2.10 "$@"; }
ETC() { echo "$BOHO_ROOT/etc/boho/bridge"; }

echo "install.sh"
setup
check "lehnt HTTP-URL ab" bash -c '! bash "$0/install.sh" --cloud-url http://api.example.com --code DEMO-1234 --image "$1" --hostname h --ip 192.0.2.1 --no-start 2>/dev/null' "$SCRIPTS" "$D1"
check "lehnt Image ohne Digest ab" bash -c '! bash "$0/install.sh" --cloud-url https://api.example.com --code DEMO-1234 --image registry.example.com/boho/bridge:latest --hostname h --ip 192.0.2.1 --no-start 2>/dev/null' "$SCRIPTS"
export -f install_ok ETC
touch "$STATE/pair-fail"
check "fehlgeschlagene Kopplung hinterlässt keinen Schlüssel" bash -c '! install_ok --no-start >/dev/null 2>&1; [[ ! -e "$(ETC)/device.key" && ! -e "$(ETC)/bridge.env" ]]'
rm "$STATE/pair-fail"
export -f install_ok ETC
health "$D1" healthy
out="$(install_ok 2>&1)"; code=$?
check "Installation erfolgreich und wartet auf Bereitschaft" [ "$code" -eq 0 ]
check "meldet Bereitschaft" grep -q "bereit" <<<"$out"
E="$(ETC)"
check "Kopplung an /devices/pair mit öffentlichem Schlüssel" bash -c 'grep -q "https://api.example.com/api/v1/devices/pair" "$STATE/curl.args" && grep -q "BEGIN PUBLIC KEY" "$STATE/curl.args" && ! grep -q "PRIVATE" "$STATE/curl.args"'
check "Konfiguration mit IDs aus der Kopplung" grep -q "^BRIDGE_DEVICE_ID=0190f3a0-0000-7000-8000-000000000301$" "$E/bridge.env"
check "Metrik-Token 64 Zeichen" grep -qE "^BRIDGE_METRICS_TOKEN=[0-9a-f]{64}$" "$E/bridge.env"
check "Geheimnisse nur für den Eigentümer lesbar" bash -c 'for f in device.key tls/server.key tls/ca.key bridge.env; do [[ "$(stat -c %a "$0/$f")" == 600 ]] || exit 1; done' "$E"
check "Zertifikat von der lokalen CA, mit Hostname und IP" bash -c 'openssl verify -CAfile "$0/tls/ca.crt" "$0/tls/server.crt" >/dev/null && openssl x509 -in "$0/tls/server.crt" -noout -ext subjectAltName | grep -q "DNS:bridge.boho.lan, IP Address:192.0.2.10"' "$E"
check "Serverzertifikat höchstens 825 Tage" bash -c 'openssl x509 -in "$0/tls/server.crt" -noout -checkend $((826*86400)) >/dev/null && exit 1 || openssl x509 -in "$0/tls/server.crt" -noout -checkend $((824*86400)) >/dev/null' "$E"
check "Gerätschlüssel ist Ed25519" bash -c 'openssl pkey -in "$0/device.key" -noout -text 2>/dev/null | grep -q "ED25519"' "$E"
check "Compose: schreibgeschützt, ohne Capabilities" bash -c 'grep -q "read_only: true" "$0/compose.yml" && grep -q "cap_drop: \[ALL\]" "$0/compose.yml"' "$E"
check "zweite Installation wird abgelehnt" bash -c '! install_ok --no-start >/dev/null 2>&1'
teardown

echo "update.sh"
setup
export -f install_ok ETC
health "$D1" healthy
install_ok >/dev/null 2>&1
E="$(ETC)"
upd() { bash "$SCRIPTS/update.sh" "$@"; }
check "ohne Signaturschlüssel abgelehnt" bash -c '! BOHO_NOW=0400 bash "$0/update.sh" --image "$1" 2>/dev/null' "$SCRIPTS" "$D2"
openssl genpkey -algorithm ed25519 2>/dev/null | openssl pkey -pubout > "$E/cosign.pub" 2>/dev/null
check "außerhalb des Wartungsfensters abgelehnt" bash -c '! BOHO_NOW=1230 bash "$0/update.sh" --image "$1" 2>/dev/null' "$SCRIPTS" "$D2"
check "Image ohne gültige Signatur abgelehnt" bash -c '! BOHO_NOW=0400 bash "$0/update.sh" --image "$1" 2>/dev/null' "$SCRIPTS" "$BAD"
check "Image läuft unverändert" [ "$(cat "$E/image")" == "$D1" ]

health "$D2" healthy
: > "$STATE/docker.log"
BOHO_NOW=0400 upd --image "$D2" >/dev/null 2>&1; code=$?
check "erfolgreiches Update im Fenster" [ "$code" -eq 0 ]
check "neues Image eingetragen, Vorversion gemerkt" bash -c '[[ "$(cat "$0/image")" == "$1" && "$(cat "$0/image.previous")" == "$2" ]]' "$E" "$D2" "$D1"
check "Reihenfolge: pull, stop alt, up neu" bash -c '[[ "$(cut -d" " -f1 "$STATE/docker.log" | tr "\n" " ")" == "pull stop up " ]]'
check "Sicherung vor dem Update mit Prüfsumme" bash -c 'f=$(ls "$0"/pre-update-*.db) && (cd "$0" && sha256sum -c "$(basename "$f").sha256" >/dev/null)' "$BOHO_ROOT/srv/boho-backup"
check "gleiche Version: nichts zu tun" bash -c 'BOHO_NOW=0400 bash "$0/update.sh" --image "$1" | grep -q "läuft bereits"' "$SCRIPTS" "$D2"

# fehlschlagendes Update → Rückkehr
health "$D1" healthy
health "$D1" healthy
BOHO_NOW=0400 upd --image "$D1" >/dev/null 2>&1 # zurück auf D1 als Ausgangslage
D3="registry.example.com/boho/bridge@sha256:$(printf 'd%.0s' {1..64})"
health "$D3" unhealthy
data="$BOHO_ROOT/var/lib/boho/data/bridge.db"
before="$(cat "$data")"
BOHO_NOW=0400 upd --image "$D3" >/dev/null 2>&1; code=$?
check "fehlgeschlagenes Update endet mit Exit 2" [ "$code" -eq 2 ]
check "Vorversion wieder eingetragen und gestartet" bash -c '[[ "$(cat "$0/image")" == "$1" && "$(cat "$STATE/running")" == "$1" ]]' "$E" "$D1"
check "Datenbank auf Stand vor dem Update zurückgespielt" bash -c '[[ "$(cat "$0")" == "$1" ]]' "$data" "$before"
check "Datenbank der fehlgeschlagenen Version aufbewahrt" bash -c 'ls "$0"/failed-*.db >/dev/null 2>&1' "$BOHO_ROOT/srv/boho-backup"
check "Notfall außerhalb des Fensters nur mit --force-window" bash -c 'health() { :; }; BOHO_NOW=1230 bash "$0/update.sh" --image "$1" --force-window 2>&1 | grep -q "erzwungen"' "$SCRIPTS" "$D2"
echo "BOHO_MAINTENANCE_WINDOW=23:30-02:00" > "$E/update.conf"
check "Fenster über Mitternacht: 22:00 abgelehnt" bash -c '! BOHO_NOW=2200 bash "$0/update.sh" --image "$1" >/dev/null 2>&1' "$SCRIPTS" "$D2"
check "Fenster über Mitternacht: 01:00 erlaubt" bash -c 'BOHO_NOW=0100 bash "$0/update.sh" --image "$1" >/dev/null 2>&1' "$SCRIPTS" "$D2"
teardown

echo
echo "$pass bestanden, $fail fehlgeschlagen"
[[ $fail -eq 0 ]]
