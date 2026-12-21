# syntax=docker/dockerfile:1
# Local Bridge im Restaurant mit ausgelieferter Kassen-App (ARC-002, OPS-008, Modul 2.11).
# Wie das API-Image zweistufig; Härtung (nur Produktionsabhängigkeiten, distroless, SBOM) in Phase 8.
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY . .
RUN --mount=type=secret,id=extra_ca,required=false,target=/run/secrets/extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    corepack enable && \
    # better-sqlite3 bringt fertige Binärdateien für linux-x64/arm64 mit (prebuilds/); ein Kompilieren
    # mit node-gyp ist unnötig und bräuchte Python und einen C-Compiler im Build-Image (DEC-058)
    sed -i '/"better-sqlite3"/d' pnpm-workspace.yaml && \
    pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@boho/local-bridge... --filter=@boho/pos-web...
# Versionsstand der Kassen-App für das Update-Skript und die Anzeige (OPS-008)
ARG BOHO_VERSION=dev
RUN echo "$BOHO_VERSION" > apps/pos-web/dist/version.txt

FROM node:22-bookworm-slim AS runtime
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG BOHO_VERSION=dev
ENV NODE_ENV=production TZ=UTC BOHO_VERSION=$BOHO_VERSION \
    BRIDGE_POS_DIR=/repo/apps/pos-web/dist \
    BRIDGE_DB_PATH=/var/lib/boho/data/bridge.db \
    BRIDGE_BACKUP_DIR=/var/lib/boho/backup
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
# Daten und Sicherungen liegen auf Volumes; Schlüssel und Zertifikate werden schreibgeschützt eingebunden
# (/etc/boho), nie ins Image gebaut (SEC-008).
RUN mkdir -p /var/lib/boho/data /var/lib/boho/backup && chown -R node:node /var/lib/boho
USER node
EXPOSE 8443
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD ["node", "apps/local-bridge/dist/ops/healthcheck.js"]
CMD ["node", "apps/local-bridge/dist/main.js"]
