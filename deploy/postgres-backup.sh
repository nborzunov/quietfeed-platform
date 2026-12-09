#!/usr/bin/env bash
set -euo pipefail
umask 077
export AWS_PAGER="" PGCONNECT_TIMEOUT=15

s3_copy() {
    : "${BACKUP_BUCKET:?Set BACKUP_BUCKET to the private backup bucket}"
    local endpoint=()
    if [[ -n ${BACKUP_S3_ENDPOINT:-} ]]; then
        endpoint=(--endpoint-url "$BACKUP_S3_ENDPOINT")
    fi
    timeout --kill-after=30s 1h aws "${endpoint[@]}" s3 cp --only-show-errors "$@"
}

restore() {
    : "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to a fresh, empty database}"
    timeout --kill-after=30s 3h pg_restore --no-password --dbname="$RESTORE_DATABASE_URL" \
        --no-owner --no-privileges --single-transaction --exit-on-error "$@"
}

case "${1:-}" in
    backup)
        : "${DATABASE_URL:?Set DATABASE_URL to the source database}"
        : "${BACKUP_BUCKET:?Set BACKUP_BUCKET to the private backup bucket}"
        work=$(mktemp -d)
        trap 'rm -rf -- "$work"' EXIT
        key="postgres/$(date -u +%Y%m%dT%H%M%SZ)-$(cat /proc/sys/kernel/random/uuid).dump"
        timeout --kill-after=30s 3h pg_dump --no-password --dbname="$DATABASE_URL" \
            --format=custom --compress=6 --no-owner --no-privileges \
            --lock-wait-timeout=30s --file="$work/backup.dump"
        pg_restore --list "$work/backup.dump" >/dev/null
        s3_copy "$work/backup.dump" "s3://$BACKUP_BUCKET/$key"
        printf 'PostgreSQL backup uploaded: %s (%s bytes)\n' "$key" "$(wc -c < "$work/backup.dump")"
        ;;
    restore)
        : "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to a fresh, empty database}"
        : "${BACKUP_BUCKET:?Set BACKUP_BUCKET to the private backup bucket}"
        if [[ ! ${2:-} =~ ^postgres/[0-9]{8}T[0-9]{6}Z-[0-9a-f-]{36}\.dump$ ]]; then
            echo "Supply the postgres/….dump object key from a successful backup." >&2
            exit 2
        fi
        work=$(mktemp -d)
        trap 'rm -rf -- "$work"' EXIT
        s3_copy "s3://$BACKUP_BUCKET/$2" "$work/backup.dump"
        restore "$work/backup.dump"
        ;;
    restore-file)
        archive=${2:?Supply the path to a local custom-format dump or - for stdin}
        if [[ $archive == - ]]; then
            restore
        else
            restore "$archive"
        fi
        ;;
    *)
        echo "Usage: postgres-backup {backup|restore OBJECT_KEY|restore-file DUMP}" >&2
        exit 2
        ;;
esac
