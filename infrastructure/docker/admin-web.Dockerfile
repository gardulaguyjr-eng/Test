# syntax=docker/dockerfile:1
# Backoffice (Next.js standalone) – ARC-013, ARC-022.
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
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
RUN pnpm turbo run build --filter=@boho/admin-web...

FROM node:22-bookworm-slim AS runtime
# Paketmanager des Basis-Images werden zur Laufzeit nicht gebraucht und bringen eigene
# Schwachstellen mit (Image-Scan, SEC-013) – entfernen.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/admin-web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/admin-web/.next/static ./apps/admin-web/.next/static
USER node
EXPOSE 3000
# API_INTERNAL_URL wird zur Laufzeit gelesen (src/proxy.ts).
CMD ["node", "apps/admin-web/server.js"]
