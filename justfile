# Recipes run from the repo root, including when just is invoked from a subdirectory.
set working-directory := "."

# List available commands
default:
    @just --list

# Install dependencies
[group('app')]
install:
    pnpm install

# Run the web dev server. Extra args are passed through: just dev --open
[group('app')]
dev *args:
    pnpm dev {{ args }}

# Build for production
[group('app')]
build:
    pnpm build

# Preview the production build. Extra args are passed through.
[group('app')]
preview *args:
    pnpm preview {{ args }}

# Run one API instance on the host (needs `just infra-up` and port 3000 free of the compose proxy)
[group('app')]
api:
    pnpm --filter api dev

# Typecheck the web app
[group('app')]
check:
    pnpm check

# Start Postgres, Redis and two API instances behind the proxy on :3000, then run the web dev server
[group('app')]
up: db-up db-ready dev

# Start the full local stack in the background (two API instances reload on source edits)
[group('db')]
db-up:
    docker compose up -d --build

# Start only Postgres, Redis, MinIO (image archive) and Elasticsearch (search), for `just api` on the host
[group('db')]
infra-up:
    docker compose up -d db redis minio minio-init elasticsearch

# Build the search index from Postgres, the first time or again (needs ELASTICSEARCH_URL in packages/api/.env)
[group('db')]
search-rebuild:
    pnpm --filter api search:rebuild

# Stop the local stack
[group('db')]
db-down:
    docker compose down

# Follow both API instances' logs
[group('app')]
api-logs:
    docker compose logs -f api-1 api-2

# Restart one API instance, e.g. to check that the other keeps serving: just api-restart 2
[group('app')]
api-restart instance="1":
    docker compose restart api-{{ instance }}

# Follow Redis logs
[group('db')]
redis-logs:
    docker compose logs -f redis

# Follow Postgres logs
[group('db')]
db-logs:
    docker compose logs -f db

# Wait until Postgres accepts connections
[group('db')]
db-ready:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! docker compose ps --status running --quiet db | grep -q .; then
        echo "Postgres is not running. Start it with: just db-up" >&2
        exit 1
    fi
    for _ in $(seq 1 30); do
        if docker compose exec -T db pg_isready -U root -d local >/dev/null 2>&1; then
            exit 0
        fi
        sleep 1
    done
    echo "Postgres did not become ready in time" >&2
    exit 1

# Apply pending migrations
[group('db')]
db-migrate: db-ready
    pnpm db:migrate

# Generate a migration from the schema. Example: just db-generate --name add-tasks
[group('db')]
db-generate *args:
    pnpm db:generate {{ args }}

# Push the schema directly, without a migration file
[group('db')]
db-push: db-ready
    pnpm db:push

# Open Drizzle Studio
[group('db')]
db-studio:
    pnpm db:studio
