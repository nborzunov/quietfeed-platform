# Production API image: compiled JavaScript with production dependencies only.
# Build from the repository root: docker build -f deploy/api.Dockerfile .
FROM node:24-slim AS base
RUN npm install --global pnpm@12.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/api/package.json packages/api/
COPY packages/web/package.json packages/web/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter api --ignore-scripts
COPY packages/api packages/api
RUN pnpm --filter api build

FROM base AS deps
RUN pnpm install --frozen-lockfile --filter api --prod --ignore-scripts

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app /app
COPY --from=build /app/packages/api/dist packages/api/dist
COPY packages/api/drizzle packages/api/drizzle
COPY packages/api/package.json packages/api/
WORKDIR /app/packages/api
USER node
EXPOSE 3000
# Each instance applies pending migrations at start under a PostgreSQL advisory lock.
CMD ["node", "dist/index.js"]
