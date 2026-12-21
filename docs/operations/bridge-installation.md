# Bridge im Restaurant: Installation, Härtung, Update, Notfall

Stand: Modul 2.11 (Phase 2). Gilt für `staging` und `production`. Zugehörige Anforderungen: OPS-007, OPS-008,
OPS-015, BAK-008, SEC-003, SEC-020, SEC-021, MON-004…007. Tests: TST-052.

> Diese Anleitung beschreibt das Vorgehen. Eine produktive Installation erfolgt erst nach ausdrücklicher
> Freigabe (Regel 31) und nach der Hosting-Entscheidung (Q-TEC-01).

## 1. Hardware und Betriebssystem

| Punkt | Vorgabe |
|---|---|
| Rechner | lüfterloser Mini-PC (x86-64 oder ARM64), mind. 4 GB RAM, 64 GB SSD; USV empfohlen |
| Zweiter Datenträger | USB-SSD oder zweite interne SSD, eingehängt unter `/srv/boho-backup` (BAK-008) |
| Betriebssystem | Debian 12 oder Ubuntu 24.04 LTS, minimale Installation, ohne Desktop |
| Netzwerk | feste IP im Restaurant-LAN (DHCP-Reservierung), kabelgebunden; Drucker im selben Netz |
| Software | Docker Engine mit Compose-Plugin aus den offiziellen Paketquellen, `openssl`, `curl`, `cosign` |

## 2. Härtung (SEC-020)

1. **Festplattenverschlüsselung:** bei der Installation LUKS für System und Sicherungsdatenträger wählen.
   Entsperren beim Start über TPM2 (`systemd-cryptenroll --tpm2-device=auto`), damit die Bridge nach einem
   Stromausfall ohne Eingabe startet. Wiederherstellungsschlüssel ausdrucken und im Tresor aufbewahren.
2. **Keine eingehenden Verbindungen aus dem Internet:** Am Router keine Portweiterleitung. Lokale Firewall:
   ```sh
   apt-get install -y nftables
   # eingehend nur: Kassen im LAN auf 8443, SSH nur aus dem Verwaltungsnetz
   nft add rule inet filter input ip saddr 192.168.1.0/24 tcp dport 8443 accept
   ```
   Die Bridge baut alle Verbindungen zur Cloud selbst auf (ausgehend, HTTPS).
3. **Fernwartung nur über einen ausgehenden, authentifizierten Tunnel** (z. B. WireGuard zu einem
   Wartungsserver oder ein Zero-Trust-Agent). SSH nur mit Schlüssel, `PasswordAuthentication no`,
   `PermitRootLogin no`. Welcher Tunnel, entscheidet der Betreiber mit dem Hosting (Q-TEC-01).
4. **Automatische Sicherheitsupdates außerhalb des Service:** `unattended-upgrades` mit
   `Unattended-Upgrade::Automatic-Reboot-Time "04:00";`, Zeitzone des Systems `Europe/Luxembourg`
   für die Zeitplanung (die Bridge selbst rechnet intern in UTC).
5. **Container:** läuft als Benutzer `node` (UID 1000), schreibgeschütztes Dateisystem, ohne Linux-Capabilities,
   `no-new-privileges` (siehe erzeugte `compose.yml`).

## 3. Installation (OPS-015)

1. Im Backoffice unter **Geräte → Kopplungscode** einen Code vom Typ **Bridge** für den Standort erzeugen.
2. Auf der Bridge (als root):
   ```sh
   ./install.sh --cloud-url https://api.example.com/api/v1 --code <CODE> \
     --image registry.example.com/boho/bridge@sha256:<digest> \
     --hostname bridge.boho.lan --ip 192.168.1.10 --backup-dir /srv/boho-backup
   ```
   Das Skript (`infrastructure/bridge/install.sh`):
   - erzeugt den Ed25519-Geräteschlüssel; nur der öffentliche Schlüssel verlässt den Rechner;
   - koppelt die Bridge mit dem Code an den Standort (ein Code gilt einmal);
   - erzeugt eine **eigene CA je Standort** (10 Jahre) und ein Serverzertifikat (825 Tage) für Hostname und IP;
   - schreibt `/etc/boho/bridge/{bridge.env,compose.yml,paths.env,update.conf,image}`; Geheimnisse nur root-lesbar;
   - erzeugt ein zufälliges Metrik-Token (64 Hex-Zeichen);
   - startet den Container und wartet, bis die Selbstprüfung `ready` meldet.
3. Den angezeigten **Fingerabdruck der CA** notieren. `ca.key` auf einen verschlüsselten USB-Stick
   übertragen, im Tresor aufbewahren und auf der Bridge löschen. Er wird nur für ein neues Serverzertifikat
   gebraucht (spätestens nach 825 Tagen).
4. DNS: `bridge.boho.lan` im Router auf die feste IP zeigen lassen.

## 4. Tablets (SEC-021, OPS-008)

1. CA-Zertifikat `/etc/boho/bridge/tls/ca.crt` per MDM als vertrauenswürdiges Profil verteilen
   (iPadOS: Profil installieren **und** unter Einstellungen → Info → Zertifikatsvertrauen aktivieren).
2. Kassen-App unter `https://bridge.boho.lan:8443/` öffnen und zum Home-Bildschirm hinzufügen (PWA).
3. Gekoppelt wird im Gerät mit einem Kopplungscode vom Typ **POS** (siehe `docs/user-guides/kasse.md`).
4. **Kiosk-Modus:** iPad mit „Geführter Zugriff“ oder MDM-Einzel-App-Modus; Android mit einem
   Kiosk-Browser bzw. „App anpinnen“ über das MDM. Bildschirmsperre und automatische Updates des Systems
   außerhalb der Servicezeiten.
5. **Versionierte Auslieferung (OPS-008):** Die Kassen-App ist Teil des Bridge-Images. Mit jedem Update der
   Bridge erhalten alle Tablets dieselbe Version; die Dateien unter `/assets/` tragen Inhalts-Hashes, der
   Service Worker hält nur die App-Hülle vor.

## 5. Betrieb und Überwachung (MON-004…007, BAK-008)

| Was | Wo |
|---|---|
| Selbstprüfung | `GET https://bridge.boho.lan:8443/lan/v1/health` → `ready`; Docker-Status `healthy` |
| Metriken | `GET /lan/v1/metrics` mit `Authorization: Bearer <BRIDGE_METRICS_TOKEN>` (Prometheus-Format) |
| Lebenszeichen, Rückstand, Konflikte | Backoffice → Geräte → Bridge-Status (Cloud, MON-005…007) |
| Sicherungen | `/srv/boho-backup/bridge-<UTC-Zeit>.db` mit `.sha256`, stündlich, die letzten 48 |
| Protokolle | `docker logs boho-bridge-bridge-1` (JSON-Zeilen, ohne PINs und Tokens) |

Metriken (Auszug): `boho_bridge_ready`, `boho_bridge_ws_connected`, `boho_bridge_sync_backlog`,
`boho_bridge_cloud_last_contact_age_seconds`, `boho_bridge_print_failed{printer}`,
`boho_bridge_printer_up{printer}`, `boho_bridge_snapshot_age_seconds`, `boho_bridge_snapshot_failures_total`.
Das Einsammeln (Prometheus-Agent im Tunnel) und die Alarmierung richten wir mit dem Hosting ein (Q-TEC-01).

## 6. Update (OPS-007)

```sh
/opt/boho/update.sh --image registry.example.com/boho/bridge@sha256:<digest>
```

1. Nur im Wartungsfenster aus `update.conf` (Standard 03:00–05:00 Europe/Luxembourg, Fenster über Mitternacht
   möglich). Notfall außerhalb: `--force-window` (wird protokolliert).
2. Nur Images mit Digest und gültiger Signatur (`cosign verify` gegen `/etc/boho/bridge/cosign.pub`).
   Ohne Signaturschlüssel installiert das Skript nichts.
3. Geordneter Stopp, danach Kopie der Datenbank als `pre-update-<Zeit>.db` mit Prüfsumme.
4. Start der neuen Version; Erfolg erst, wenn der Container `healthy` ist (Selbstprüfung).
5. Sonst automatische Rückkehr: Die Datenbank der fehlgeschlagenen Version bleibt als `failed-<Zeit>.db`
   erhalten, die gesicherte Datenbank wird zurückgespielt, die Vorversion gestartet (Exit-Code 2).

Hat die fehlgeschlagene Version in der kurzen Zeit Ereignisse an die Cloud gemeldet, erkennt der Abgleich
die Abweichung und hält den Upload an (`boho_bridge_sync_diverged 1`, DEC-060). Dann die Datei
`failed-<Zeit>.db` nicht löschen und den Support einschalten.

## 7. Notfall

| Lage | Vorgehen |
|---|---|
| Bridge startet nicht | `docker logs`; Vorversion aus `image.previous` in `image` eintragen, `docker compose … up -d` |
| Datenbank beschädigt | Bridge stoppen, neueste Sicherung prüfen (`sha256sum -c`), nach `/var/lib/boho/data/bridge.db` kopieren, starten. Nicht hochgeladene Ereignisse seit der Sicherung sind auf den Tablets noch im Ausgang und werden erneut gesendet; Abweichungen zeigt der Abgleich an |
| Hardwaredefekt | Ersatzrechner nach Abschnitt 1–3 mit **neuem** Kopplungscode installieren, alte Bridge im Backoffice widerrufen, neueste Sicherung einspielen |
| Zertifikat abgelaufen | mit dem verwahrten `ca.key` ein neues Serverzertifikat ausstellen (Befehle wie in `install.sh`), Container neu starten; Tablets müssen nichts ändern |
