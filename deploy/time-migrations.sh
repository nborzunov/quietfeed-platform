#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ! -f $1 ]]; then
    echo "Usage: $0 PRE_MIGRATION_DUMP CANDIDATE_API_IMAGE" >&2
    exit 2
fi
dump=$(realpath "$1")
api_image=$2
postgres_image=${REHEARSAL_POSTGRES_IMAGE:-postgres:18-bookworm}
backup_image=${REHEARSAL_BACKUP_IMAGE:-media-crawler-postgres-backup}
name="migration-rehearsal-$(cat /proc/sys/kernel/random/uuid)"
database_url="postgresql://postgres:rehearsal@$name:5432/rehearsal"

cleanup() {
    docker rm -fv "$name" >/dev/null 2>&1 || true
    docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker network create --internal "$name" >/dev/null
docker run -d --name "$name" --network "$name" \
    -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=rehearsal "$postgres_image" >/dev/null
for ((attempt = 0; attempt < 60; attempt++)); do
    if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d rehearsal >/dev/null; then
        break
    fi
    sleep 1
done
docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d rehearsal >/dev/null
docker run --rm -i --network "$name" -e RESTORE_DATABASE_URL="$database_url" \
    "$backup_image" restore-file - < "$dump"
docker exec "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d rehearsal -c 'ANALYZE'
stats() {
    docker exec "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d rehearsal \
        -c "SELECT pg_database_size(current_database()) AS database_bytes,
                   pg_total_relation_size('public.posts') AS posts_bytes,
                   (SELECT count(*) FROM posts) AS posts;" \
        -c 'SELECT to_timestamp(created_at / 1000.0) AS latest_applied
            FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1;'
}
echo "Baseline"
stats
echo "Migration wall time (includes process startup and advisory-lock acquisition)"
time docker run --rm --network "$name" -e DATABASE_URL="$database_url" \
    -e SESSION_SECRET=disposable-rehearsal-secret-only "$api_image" \
    node dist/infrastructure/db/migrate.js
echo "After migration"
stats
