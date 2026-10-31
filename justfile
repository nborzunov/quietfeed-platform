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

# Run the API dev server
[group('app')]
api:
    pnpm --filter api dev

# Typecheck the web app
[group('app')]
check:
    pnpm check

# Start Postgres, apply migrations, and run the dev server
[group('app')]
up: db-up db-ready db-migrate dev

# Start Postgres in the background
[group('db')]
db-up:
    docker compose up -d

# Stop Postgres
[group('db')]
db-down:
    docker compose down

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
