# Deployment

Production runs on Railway in one project (`media-crawler`) with one environment (`production`), in the EU West region. Railway rebuilds each app service from `main` after the `Verify` workflow passes ("Wait for CI").

[`.railway/railway.ts`](../.railway/railway.ts) defines the services, sources, builds, health checks, replicas, volumes and the public domain. Preview changes with `railway config plan` and apply them with `railway config apply`. Variables are unmanaged: they live only in Railway and are listed below.

## Services

| Service           | Source                                       | Notes                                                                                                                        |
| ----------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `web`             | `deploy/web.Dockerfile`                      | The only public service. Caddy serves the static SvelteKit build, proxies `/api` to every API replica and `/media` to MinIO. |
| `api`             | `deploy/api.Dockerfile`                      | Two replicas, private only. Each replica applies pending migrations at start under a PostgreSQL advisory lock.               |
| `Postgres`        | Railway PostgreSQL                           | Sessions and all durable state.                                                                                              |
| `postgres-backup` | `deploy/postgres-backup.Dockerfile`          | Private single-run cron service for PostgreSQL dumps.                                                                        |
| `Redis`           | Railway Redis                                | Jobs, schedules, rate limits and live fan-out. Must run with `--appendonly yes --maxmemory-policy noeviction`.               |
| `minio`           | `pgsty/minio` image with a volume on `/data` | Image archive bucket `media-crawler-images` with anonymous download; reachable only through `web` at `/media`.               |

MinIO's start command creates the bucket on every boot; it is idempotent.

## Variables

`api`:

| Variable                                                        | Value                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                  | `${{Postgres.DATABASE_URL}}`                                                          |
| `REDIS_URL`                                                     | `${{Redis.REDIS_URL}}`                                                                |
| `HOST` / `PORT`                                                 | `::` / `3000` (private networking needs the IPv6 bind)                                |
| `NODE_ENV`                                                      | `production`                                                                          |
| `SESSION_SECRET`                                                | random, at least 32 characters                                                        |
| `WEB_ORIGIN`                                                    | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}`                                              |
| `COOKIE_SECURE`                                                 | `true`                                                                                |
| `TRUST_PROXY_HOPS`                                              | `1` (the web Caddy)                                                                   |
| `RESEND_API_KEY` / `MAIL_FROM`                                  | set by the owner; `MAIL_FROM` uses `onboarding@resend.dev` until a domain is verified |
| `IMAGE_BUCKET` / `IMAGE_BUCKET_ENDPOINT`                        | `media-crawler-images` / `http://${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`              |
| `IMAGE_BUCKET_ACCESS_KEY_ID` / `IMAGE_BUCKET_SECRET_ACCESS_KEY` | `${{minio.MINIO_ROOT_USER}}` / `${{minio.MINIO_ROOT_PASSWORD}}`                       |
| `IMAGE_BUCKET_FORCE_PATH_STYLE`                                 | `true`                                                                                |
| `IMAGE_PUBLIC_BASE_URL`                                         | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}/media/media-crawler-images`                   |

`web`: `PORT=8080`, `API_HOST=${{api.RAILWAY_PRIVATE_DOMAIN}}`, `API_PORT=3000`, `MEDIA_HOST=${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`.

`minio`: `MINIO_ROOT_USER` (at least 3 characters) and a random `MINIO_ROOT_PASSWORD`.

## PostgreSQL backups

The `postgres-backup` service runs daily at **02:00 UTC** on Railway's [cron schedule](https://railway.com/guides/run-scheduled-and-recurring-tasks-with-cron). It uploads a compressed PostgreSQL custom-format dump to a private, separate S3-compatible bucket under `postgres/`. The timestamp and UUID identify an immutable backup key. The dump is written to temporary disk and checked for a readable archive catalog before upload. The job bounds its dump and upload time and exits after each run. A healthy daily schedule gives approximately 24 hours of data-loss exposure. Take and verify an on-demand dump before an irreversible migration.

| Variable                                      | Value                                                                |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`                                | `${{Postgres.DATABASE_URL}}`, the private PostgreSQL connection      |
| `BACKUP_BUCKET`                               | Dedicated private backup bucket name                                 |
| `BACKUP_S3_ENDPOINT`                          | HTTPS endpoint for an S3-compatible provider. Leave unset for AWS S3 |
| `AWS_DEFAULT_REGION`                          | Bucket region or provider signing region                             |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Dedicated upload credentials scoped to `postgres/*`                  |
| `AWS_SESSION_TOKEN`                           | Only for credentials that include a renewable session token          |

The image uses PostgreSQL 18 tools. Confirm the production server major before activation and update the client image before upgrading production past it. The database role needs to read all app schemas and data. A dump includes the Drizzle journal and durable app tables. Provision roles and credentials separately. Redis, deployment variables and MinIO image bytes are outside the dump.

### Owner activation

1. Create a private, encrypted S3 bucket in a separate failure domain from Railway. Keep bucket versioning off for the supplied policy, block public access, and install [the lifecycle rule](../deploy/postgres-backup-lifecycle.json) on the dedicated bucket. It makes completed dumps eligible to expire after 14 days and aborts unfinished multipart uploads after one day. Expiry is asynchronous and must apply to all saved copies of account data. Read the policy back and confirm it retained both actions. The local MinIO fixture retained expiration but omitted the multipart-abort action, so verify this on the chosen provider. Check versioning and object lock settings before relying on [physical expiration](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html).
2. Create separate credentials for upload and recovery. The cron job needs object writes and permission to abort its multipart uploads for `postgres/*`. Keep read/list recovery credentials outside the Railway worker. Keep lifecycle administration with the bucket owner.
3. After the PR reaches `main`, preview `railway config plan` against the linked production environment. Confirm it adds only the intended backup service and schedule before applying. Set the service variables in Railway and confirm the worker uses the private Postgres address and the external HTTPS S3 endpoint.
4. Trigger `railway cron run -s postgres-backup`. Check `railway cron list -s postgres-backup`, find the successful upload line and verify the corresponding object. Restore it into a disposable database before relying on the schedule. Confirm the next scheduled run independently. Arrange a bucket freshness alert or a daily check for a completed dump less than 26 hours old, so skipped jobs are detectable even when there is no failure log.

On AWS S3, install the policy with the bucket owner's credentials:

```sh
aws s3api put-bucket-lifecycle-configuration --bucket "$BACKUP_BUCKET" \
  --lifecycle-configuration file://deploy/postgres-backup-lifecycle.json
aws s3api get-bucket-lifecycle-configuration --bucket "$BACKUP_BUCKET"
```

### Restore and drill

Run the local end-to-end drill from the repository root with Docker. It creates an isolated network with disposable PostgreSQL and MinIO, uploads a real dump through the backup image, downloads that object, restores into a fresh database and fails if Source or Post row counts differ. It cleans up the containers and their volumes.

```sh
docker build -t media-crawler-postgres-backup -f deploy/postgres-backup.Dockerfile .
deploy/postgres-restore-drill.sh
```

For a production object drill, provision a fresh PostgreSQL database on an isolated recovery host with the same server major (or a compatible newer major). Export `RESTORE_DATABASE_URL`, `BACKUP_BUCKET`, the provider region and endpoint, and the recovery credentials in that shell. Make sure the isolated database is reachable from Docker. Use the full object key from the upload log or bucket listing.

```sh
docker run --rm -e RESTORE_DATABASE_URL -e BACKUP_BUCKET -e BACKUP_S3_ENDPOINT \
  -e AWS_DEFAULT_REGION -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN \
  media-crawler-postgres-backup restore "$backup_key"
```

For a local archive, mount it read-only and use `restore-file /tmp/backup.dump` in the same image. Both restore modes use a single transaction with exit-on-error and preserve the original database. The restore intentionally uses the target role for ownership and grants.

Compare counts for Sources, Posts, subscriptions, users, saved Post state and the migration journal with the snapshot or incident evidence. Counts from a changing live source can differ after the dump. Check selected saved Posts and their image links with an isolated API, with production jobs and email disabled. Restrict access to restored personal data and destroy disposable copies after the drill. Repeat after changing PostgreSQL major, storage provider or backup configuration.

For incident cutover, pause app writers and outbound jobs, retain the affected database for investigation if feasible, and validate the recovered database before changing the API connection. Reconcile accounts erased since the snapshot and delivery state since the snapshot before resuming access or sending mail. Start the compatible app revision and verify readiness, then resume workers. Review Redis separately for stale jobs. [ADR 0002](adr/0002-erase-deleted-accounts.md) covers erasure.

## Image archive capacity

The [image-origin rules](../packages/api/src/domain/images/imageOrigins.ts) select up to one Source image and up to 21 distinct images per Post (one main image and 20 inline images) per archive request. Each distinct image adds up to four objects. The [processor](../packages/api/src/infrastructure/images/sharpImageProcessor.ts) stores original bytes plus 160, 480 and 1200 px-wide WebPs at quality 80, without enlargement and with animation preserved. Each input original is capped at [10 MiB](../packages/api/src/infrastructure/images/guardedImageFetcher.ts). A Post can therefore contribute up to 84 objects and 210 MiB of originals plus variant bytes. A Source can contribute four artwork objects and up to 10 MiB of original artwork, plus its Posts. These are per-request maxima. Repeated artwork changes can accumulate over time.

For estimates, sum the four file sizes for each unique content hash across the Source and its Posts. A 250 KiB original and 75 KiB of variants would add 325 KiB for one Source artwork or one Post image and about 6.7 MiB for a 21-image Post at those sizes. WebP output sizes depend on content and frame count, so measure the bucket for actual capacity. URLs are deduplicated and binary-identical images share content-hash keys across Posts and Sources. A bucket listing cannot assign shared objects exclusively to any one Post or Source.

Run this from a shell that can reach MinIO (for production, use a Railway-private execution path or a secured tunnel). Supply `IMAGE_BUCKET`, `IMAGE_BUCKET_ENDPOINT` and the standard AWS credential and region variables for a MinIO identity with bucket-list permission. The script walks the bucket and prints object count and exact payload bytes. It exits unsuccessfully at **4,000,000,000 bytes** or on listing failure.

```sh
deploy/image-archive-usage.sh
```

The Railway volume definition already declares alerts at 80%, 95% and 100%. The owner should verify the 80% alert and its recipients, record the initial bucket and Railway volume readings, and use the volume reading as the capacity signal because it includes filesystem and MinIO overhead. If the archive reaches 80%, investigate growth and plan storage expansion or migration before it fills. Favorites/Later membership alone cannot establish whether an image still serves a retained Post, and the same image may serve multiple Posts or Sources. Keep objects intact under [ADR 0001](adr/0001-retain-removed-domain-entities.md). The owner still needs to decide whether to replicate the image archive off-volume for recovery and where to move it as it grows.

## Migration rehearsal

Before shipping a migration that can rewrite a table or block readers, take a custom-format dump of the last deployed schema, including the `drizzle` schema and journal. Use a securely handled production snapshot or seed a disposable database at the last deployed revision with representative Post counts, text sizes and date formats, user state and indexes. Capture a fresh dump before the first test run. A snapshot taken after a migration cannot measure that migration. Set the rehearsal server image to the production PostgreSQL major.

```sh
docker build -t media-crawler-postgres-backup -f deploy/postgres-backup.Dockerfile .
docker build -t media-crawler-api-candidate -f deploy/api.Dockerfile .
deploy/time-migrations.sh /secure/path/before-migration.dump media-crawler-api-candidate
```

The script restores into a new PostgreSQL container on an isolated Docker network, runs `ANALYZE`, invokes the candidate's migration-only entry point (which calls the same `migrateWithLock` as API startup), and prints elapsed time, database and Posts size, Post count and journal position before and after. Override `REHEARSAL_POSTGRES_IMAGE` (default `postgres:18-bookworm`) or `REHEARSAL_BACKUP_IMAGE` to match the drill environment. Check that the journal advanced for the expected migration and record hardware, input size and elapsed time alongside the deployment decision. Use a fresh clone for each run.

The advisory lock serializes the starting replicas. It does not prevent normal queries or limit the wait for PostgreSQL table locks. Drizzle runs the pending migration SQL in a transaction. `0011_reader_flow` takes an `ACCESS EXCLUSIVE` lock and rewrites `posts` when it converts the publication date from text to a timestamp. This can block reads and writes until commit. Existing transactions, including an overlapping `pg_dump`, can delay lock acquisition. An idle rehearsal measures rewrite cost, with no production lock queue. For a risky deploy, use a disposable workload with representative concurrency as a separate check, review free disk for the rewrite and indexes, and compare the measured time plus lock wait against the API's 120-second readiness budget. Arrange a write pause or an explicit migration window if needed.

## Limits

Without a verified email domain, Resend delivers only to the Resend account owner, so only that address can sign in. The Hobby plan caps each volume at 5 GB.
