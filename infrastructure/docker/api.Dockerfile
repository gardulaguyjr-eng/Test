# syntax=docker/dockerfile:1
# API und Worker (gleiches Image, anderer Befehl) – ARC-003, ARC-022.
# Phase 1: einfaches Zwei-Stufen-Image. Härtung (prod-only node_modules, distroless, SBOM) in Phase 8 (OPS/SEC).
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY . .
# Optionales Zusatz-Zertifikat für Build-Umgebungen hinter einem TLS-Proxy:
#   docker build --secret id=extra_ca,src=/pfad/ca.crt ...   (landet nicht im Image)
RUN --mount=type=secret,id=extra_ca,required=false,target=/run/secrets/extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    corepack enable && \
    # better-sqlite3 gehört zur Local Bridge und wird hier nicht gebraucht: Build-Skript nicht ausführen (DEC-058)
    sed -i '/"better-sqlite3"/d' pnpm-workspace.yaml && \
    pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@boho/api...

FROM node:22-bookworm-slim AS runtime
# Paketmanager des Basis-Images werden zur Laufzeit nicht gebraucht und bringen eigene
# Schwachstellen mit (Image-Scan, SEC-013) – entfernen.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production TZ=UTC
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
USER node
EXPOSE 4000
# Secrets kommen ausschließlich aus der Umgebung (SEC-008), nie aus dem Image.
CMD ["node", "apps/api/dist/main.js"]
