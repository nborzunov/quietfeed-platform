#!/usr/bin/env bash
set -euo pipefail

backup_image=${DRILL_BACKUP_IMAGE:-media-crawler-postgres-backup}
name="restore-drill-$(cat /proc/sys/kernel/random/uuid)"
db="$name-db"
s3="$name-s3"
minio_image=pgsty/minio:RELEASE.2026-08-04T00-00-00Z
cleanup() {
    docker rm -fv "$db" "$s3" >/dev/null 2>&1 || true
    docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker network create --internal "$name" >/dev/null
docker run -d --name "$db" --network "$name" -e POSTGRES_PASSWORD=drill \
    -e POSTGRES_DB=original postgres:18-bookworm >/dev/null
docker run -d --name "$s3" --network "$name" -e MINIO_ROOT_USER=drill-user \
    -e MINIO_ROOT_PASSWORD=drill-secret "$minio_image" minio server /data >/dev/null

for ((attempt = 0; attempt < 60; attempt++)); do
    if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d original >/dev/null; then
        break
    fi
    sleep 1
done
psql() {
    docker exec "$db" psql -X -v ON_ERROR_STOP=1 -U postgres "$@"
}
psql -d original \
    -c 'CREATE DATABASE recovered' \
    -c 'CREATE TABLE sources (id int PRIMARY KEY)' \
    -c 'CREATE TABLE posts (id int PRIMARY KEY, source_id int REFERENCES sources, body text)' \
    -c 'INSERT INTO sources SELECT generate_series(1, 25)' \
    -c "INSERT INTO posts SELECT i, 1 + i % 25, md5(i::text) FROM generate_series(1, 10000) AS i"

# Dedicated local bucket. Its credentials only work inside this disposable network.
backup_env=(
    --network "$name"
    -e "BACKUP_S3_ENDPOINT=http://$s3:9000"
    -e BACKUP_BUCKET=drill-backups
    -e AWS_ACCESS_KEY_ID=drill-user
    -e AWS_SECRET_ACCESS_KEY=drill-secret
    -e AWS_DEFAULT_REGION=us-east-1
)
for ((attempt = 0; attempt < 60; attempt++)); do
    if docker exec "$s3" mc alias set drill http://localhost:9000 drill-user drill-secret >/dev/null 2>&1; then
        break
    fi
    sleep 1
done
docker exec "$s3" mc mb drill/drill-backups

log=$(docker run --rm "${backup_env[@]}" \
    -e "DATABASE_URL=postgresql://postgres:drill@$db:5432/original" "$backup_image")
printf '%s\n' "$log"
key=$(awk '/^PostgreSQL backup uploaded: / { print $4 }' < <(printf '%s\n' "$log"))
docker run --rm "${backup_env[@]}" \
    -e "RESTORE_DATABASE_URL=postgresql://postgres:drill@$db:5432/recovered" \
    "$backup_image" restore "$key"

row_counts() {
    psql -d "$1" -At -c "SELECT 'sources', count(*) FROM sources
                        UNION ALL SELECT 'posts', count(*) FROM posts
                        ORDER BY 1"
}
original=$(row_counts original)
recovered=$(row_counts recovered)
diff -u <(printf '%s\n' "$original") <(printf '%s\n' "$recovered")
printf 'Source and restored row counts match:\n%s\n' "$recovered"
