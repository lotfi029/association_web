# DEPLOY-WEB: ghcr.io/lotfi029/ams-web:<full git sha> (api repo docs/DEPLOY-HOSTINGER.md).
# Node 24: @angular/build 22.1.x requires node ^22.22.3 || ^24.15.0 || >=26.
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
# extra_ca (optional BuildKit secret): a TLS-inspecting proxy's CA, for building behind one
# (`--secret id=extra_ca,src=<ca.pem>`). Absent in CI; never stored in a layer.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/dist/association_web/browser /srv
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:2019/config/ || exit 1
