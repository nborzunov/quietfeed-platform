# Production web image: the static SvelteKit build served by Caddy, which also
# proxies /api to the API replicas and /media to the image archive.
# Build from the repository root: docker build -f deploy/web.Dockerfile .
FROM node:24-slim AS build
RUN npm install --global pnpm@12.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/api/package.json packages/api/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile --filter web --ignore-scripts
COPY packages/web packages/web
# The web client imports the API's contracts and pure domain rules from source.
COPY packages/api/src packages/api/src
WORKDIR /app/packages/web
# The scaffolded server database module validates DATABASE_URL at build time; the static build never connects.
ARG PUBLIC_SENTRY_DSN
ARG PUBLIC_SENTRY_ENVIRONMENT=production
ARG PUBLIC_SENTRY_RELEASE
ARG RAILWAY_GIT_COMMIT_SHA
RUN PUBLIC_SENTRY_RELEASE="${PUBLIC_SENTRY_RELEASE:-${RAILWAY_GIT_COMMIT_SHA}}" \
    DATABASE_URL=postgres://fixture:fixture@127.0.0.1:1/unused pnpm build

COPY deploy/web.Caddyfile deploy/build-web-caddyfile.mjs /app/deploy/
RUN node /app/deploy/build-web-caddyfile.mjs build/200.html /app/deploy/web.Caddyfile > /app/deploy/Caddyfile

FROM caddy:2
COPY --from=build /app/deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/packages/web/build /srv
