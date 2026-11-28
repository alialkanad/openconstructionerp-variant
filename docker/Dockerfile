# Variant build of OpenConstructionERP.
#
# The official image stays the base: this file only ADDS the Variant modules.
#   1. frontend: upstream source at the same version + our module, rebuilt.
#   2. final:    the official image + our backend module + the rebuilt frontend.
# Nothing upstream is edited except one line appended to the frontend module
# registry (frontend/src/modules/_registry.ts) so the page is registered.
ARG OCE_VERSION=20.4.1

FROM node:26.10-alpine AS frontend-build
ARG OCE_VERSION
RUN apk add --no-cache git
WORKDIR /build
RUN git clone --depth 1 --branch "v${OCE_VERSION}" https://github.com/datadrivenconstruction/OpenConstructionERP.git upstream
WORKDIR /build/upstream/frontend
RUN npm config set fetch-retries 5 && npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/variant-payroll/ src/modules/variant-payroll/
COPY docker/register_modules.mjs /tmp/register_modules.mjs
RUN node /tmp/register_modules.mjs src/modules/_registry.ts variant-payroll:variantPayroll
# Upstream's full typecheck is skipped (it is upstream's gate, already passed at
# release). Our own module is type-checked with upstream's strict settings.
RUN printf '{"extends":"./tsconfig.json","include":["src/modules/variant-payroll","src/vite-env.d.ts"]}' > tsconfig.variant.json \
 && node --max-old-space-size=12288 ./node_modules/typescript/bin/tsc -p tsconfig.variant.json --noEmit
RUN node --max-old-space-size=12288 ./node_modules/vite/bin/vite.js build

FROM ghcr.io/datadrivenconstruction/openconstructionerp:${OCE_VERSION}
USER root
COPY backend/variant_payroll/ /app/backend/app/modules/variant_payroll/
RUN rm -rf /app/backend/app/_frontend_dist
COPY --from=frontend-build /build/upstream/frontend/dist /app/backend/app/_frontend_dist/
RUN chown -R oe:oe /app/backend/app/modules/variant_payroll /app/backend/app/_frontend_dist
USER oe
LABEL org.opencontainers.image.title="OpenConstructionERP (Variant build)" \
      org.opencontainers.image.source="https://github.com/alialkanad/openconstructionerp-variant"
