# syntax=docker/dockerfile:1
# API und Worker (gleiches Image, anderer Befehl) – ARC-003, ARC-022.
# Phase 1: einfaches Zwei-Stufen-Image. Härtung (prod-only node_modules, distroless, SBOM) in Phase 8 (OPS/SEC).
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
WORKDIR /repo
COPY . .
# Optionales Zusatz-Zertifikat für Build-Umgebungen hinter einem TLS-Proxy:
#   docker build --secret id=extra_ca,src=/pfad/ca.crt ...   (landet nicht im Image)
RUN --mount=type=secret,id=extra_ca,required=false,target=/run/secrets/extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    corepack enable && pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@boho/api...

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production TZ=UTC
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
USER node
EXPOSE 4000
# Secrets kommen ausschließlich aus der Umgebung (SEC-013), nie aus dem Image.
CMD ["node", "apps/api/dist/main.js"]
