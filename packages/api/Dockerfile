# Local API instance for compose: dependencies are installed in the image and
# the source is mounted, so `tsx watch` reloads on edits. Build from the repo root.
FROM node:24-slim
RUN npm install --global pnpm@12.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/api/package.json packages/api/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile --filter api --ignore-scripts
COPY packages/api packages/api
WORKDIR /app/packages/api
EXPOSE 3000
CMD ["node", "--import", "tsx", "--watch-path=src", "src/index.ts"]
