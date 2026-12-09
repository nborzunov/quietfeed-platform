#!/usr/bin/env bash
set -euo pipefail
: "${IMAGE_BUCKET:?Set IMAGE_BUCKET to the archive bucket}"
: "${IMAGE_BUCKET_ENDPOINT:?Set IMAGE_BUCKET_ENDPOINT to a reachable MinIO endpoint}"
export AWS_PAGER=""

# Object payload bytes. Compare Railway volume telemetry separately for disk overhead.
usage=$(aws --endpoint-url "$IMAGE_BUCKET_ENDPOINT" s3 ls "s3://$IMAGE_BUCKET/" \
    --recursive --summarize | awk '
        /^ *Total Objects:/ { objects = $3 }
        /^ *Total Size:/ { bytes = $3 }
        END {
            if (objects == "" || bytes == "") exit 2
            print objects, bytes
        }
    ')
read -r objects bytes < <(printf '%s\n' "$usage")
printf 'Objects: %s\nPayload bytes: %s\n' "$objects" "$bytes"
if (( bytes >= 4000000000 )); then
    echo "Image archive is at or above 4 GB of payload" >&2
    exit 1
fi
