# Deployment

Production runs on Railway in one project (`media-crawler`) with one environment (`production`), in the EU West region. Railway rebuilds each app service from `main` after the `Verify` workflow passes ("Wait for CI").

[`.railway/railway.ts`](../.railway/railway.ts) defines the services, sources, builds, health checks, replicas, volumes and the public domain. Preview changes with `railway config plan` and apply them with `railway config apply`. Variables are unmanaged: they live only in Railway and are listed below.

## Services

| Service           | Source                                       | Notes                                                                                                                        |
| ----------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `web`             | `deploy/web.Dockerfile`                      | The only public service. Caddy serves the static SvelteKit build, proxies `/api` to every API replica and `/media` to MinIO. |
| `api`             | `deploy/api.Dockerfile`                      | One replica, private only; it can run on several. Each applies pending migrations at start under a PostgreSQL advisory lock. |
| `Postgres`        | Railway PostgreSQL                           | Sessions and all durable state.                                                                                              |
| `postgres-backup` | `deploy/postgres-backup.Dockerfile`          | Private single-run cron service for PostgreSQL dumps.                                                                        |
| `Redis`           | Railway Redis                                | Jobs, schedules, rate limits and live fan-out. Must run with `--appendonly yes --maxmemory-policy noeviction`.               |
| `minio`           | `pgsty/minio` image with a volume on `/data` | Image archive bucket `media-crawler-images` with anonymous download; reachable only through `web` at `/media`.               |

MinIO's start command creates the bucket on every boot; it is idempotent.

## Variables

`api`:

| Variable                                                        | Value                                                                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                  | `${{Postgres.DATABASE_URL}}`                                                                                                                                 |
| `REDIS_URL`                                                     | `${{Redis.REDIS_URL}}`                                                                                                                                       |
| `HOST` / `PORT`                                                 | `::` / `3000` (private networking needs the IPv6 bind)                                                                                                       |
| `NODE_ENV`                                                      | `production`                                                                                                                                                 |
| `SESSION_SECRET`                                                | random, at least 32 characters                                                                                                                               |
| `WEB_ORIGIN`                                                    | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}`                                                                                                                     |
| `COOKIE_SECURE`                                                 | `true`                                                                                                                                                       |
| `TRUST_PROXY_HOPS`                                              | `1` (the web Caddy)                                                                                                                                          |
| `RESEND_API_KEY` / `MAIL_FROM`                                  | set by the owner; `MAIL_FROM` uses `onboarding@resend.dev` until a domain is verified                                                                        |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`      | set by the owner to turn on Push; see below                                                                                                                  |
| `IMAGE_BUCKET` / `IMAGE_BUCKET_ENDPOINT`                        | `media-crawler-images` / `http://${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`                                                                                     |
| `IMAGE_BUCKET_ACCESS_KEY_ID` / `IMAGE_BUCKET_SECRET_ACCESS_KEY` | `${{minio.MINIO_ROOT_USER}}` / `${{minio.MINIO_ROOT_PASSWORD}}`                                                                                              |
| `IMAGE_BUCKET_FORCE_PATH_STYLE`                                 | `true`                                                                                                                                                       |
| `IMAGE_PUBLIC_BASE_URL`                                         | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}/media/media-crawler-images`                                                                                          |
| `YOUTUBE_API_KEY`                                               | set by the owner; the API doesn't start in production without it                                                                                             |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`                   | owner's app; the API doesn't start in production without them                                                                                                |
| `SPOTIFY_MARKET`                                                | optional; default `US` (the country the Spotify catalog is read in)                                                                                          |
| `OLDER_POSTS_PAGES_PER_SECOND`                                  | optional; default `2`                                                                                                                                        |
| `OPML_IMPORT_MAX_BYTES` / `OPML_IMPORT_MAX_FEEDS`               | optional; default `2000000` and `2000`                                                                                                                       |
| `PLATFORMS_OFF`                                                 | optional; platforms switched off, such as `telegram,twitch` (see "Platforms" below)                                                                          |
| `ELASTICSEARCH_URL`                                             | `http://${{elasticsearch.RAILWAY_PRIVATE_DOMAIN}}:9200`                                                                                                      |
| `ELASTICSEARCH_PASSWORD`                                        | `${{elasticsearch.ELASTIC_PASSWORD}}`; `ELASTICSEARCH_USERNAME` is unset and defaults to `elastic`                                                           |
| `SEARCH_ENABLED`                                                | `true`; `false` hides search from readers                                                                                                                    |
| `YOUTUBE_NOTICE_TRIAL_SECRET`                                   | random, at least 32 characters; only during the try-out of [#138](https://github.com/nborzunov/quietfeed-platform/issues/138), without it the try-out is off |

`web`: `PORT=8080`, `API_HOST=${{api.RAILWAY_PRIVATE_DOMAIN}}`, `API_PORT=3000`, `MEDIA_HOST=${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`.

The API doesn't start in production without `RESEND_API_KEY`, `MAIL_FROM`, `YOUTUBE_API_KEY`, `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`, or while `REDIS_URL`, `WEB_ORIGIN`, `COOKIE_SECURE` or `SESSION_SECRET` has its development value. The error names each one; the deploy fails its health check and the running version stays.

Push notifications are off, and Settings doesn't offer them, until the three `VAPID_*` variables are set. Make the pair once with `pnpm --filter api push:keys` and keep it: after a change a browser gets nothing until its reader next opens the app there. `VAPID_SUBJECT` is a `mailto:` address or an `https:` page where browser push services (Google, Mozilla, Apple) can reach the operator. The API refuses to start with only some of them or with keys that don't belong together.

`minio`: `MINIO_ROOT_USER` (at least 3 characters) and a random `MINIO_ROOT_PASSWORD`.

## Global search

**On since 2026-12-28** (slice S8 of [issue #30](https://github.com/nborzunov/quietfeed-platform/issues/30)), at roughly $10 a month. That day all 30 Posts in PostgreSQL were in the index, and 15 searches through the app's own code each found their Post: 276 ms for the first, 31–54 ms after it. Elasticsearch used about 1.02 GB of its 1.07 GB limit with 45% of its heap in use, so watch for restarts.

`elasticsearch` in [`.railway/railway.ts`](../.railway/railway.ts) is one private node limited to 1 GB, with a password and its own volume. It has no backups, because the index is rebuilt from PostgreSQL ([ADR 0004](adr/0004-elasticsearch-for-global-search.md)). [Its image](../deploy/elasticsearch.Dockerfile) covers what Railway does differently, checked locally on 2026-12-28 with a root-owned volume, an IPv6-only network and a 1 GB limit:

- The volume is mounted as root, and Elasticsearch won't run as root: the start script hands over `/data/elasticsearch` and continues as user 1000.
- The private network is IPv6: it listens on `::`.
- `vm.max_map_count` can't be raised: `node.store.allow_mmap` is `false`.

Railway's HTTP log records the path `/search` without the query (checked in production on 2026-12-28), so readers' words don't reach it.

To set it up again:

1. Run `railway config plan`, then `railway config apply`, to create `elasticsearch` and `elasticsearch-volume`.
2. On `elasticsearch`, set a random `ELASTIC_PASSWORD` and `ES_JAVA_OPTS=-Xms512m -Xmx512m`.
3. On `api`, set the variables in the table above except `SEARCH_ENABLED`, and deploy.
4. Rebuild the index, and compare its count with the number of Posts in PostgreSQL.
5. Set `SEARCH_ENABLED=true` and deploy. The API doesn't start with it unless the URL and password are set.
6. Search as a reader, and check that `media_crawler_search_changes{state="waiting"}` returns to 0.

**Rebuild:** run `node dist/infrastructure/search/rebuildIndex.js` in an `api` container (`railway ssh`, which needs an SSH key registered with Railway). Without a key, set it once as `preDeploy` on `api` in `.railway/railway.ts`, apply, then remove it and apply again. Railway drops the output of a container that ends quickly, so end the command with `sleep 6`.

**Rollback:** set `SEARCH_ENABLED=false`. The migrations and the index can stay.

A rebuild waits out an outage of about a minute. One that gives up removes its unfinished index and changes nothing readers see. If it can't remove it, it says so: run it again once Elasticsearch is back.

**After a release that changes how text is indexed** (`postIndexDefinition.ts`), run the rebuild. Search works meanwhile; the API logs `search needs attention` and reports `search_index_outdated` until it is done.

**Alerts:** an outage fails no job and no health check, so `search.sync` reports to Sentry instead, and again every hour while it lasts:

- `search_index_unavailable`: for 10 minutes Elasticsearch didn't answer or had no index. Check that the service runs (Railway stops restarting it after 10 failures). If its data is gone, rebuild.
- `search_index_behind`: Elasticsearch answers, but a change has waited over 10 minutes. The API log says why.
- `search_index_outdated`: rebuild.

`media_crawler_search_oldest_change_seconds` shows the same delay.

Go back to the owner if 1 GB isn't enough with production's Posts, or if typical searches take over 300 ms.

## PostgreSQL backups

Railway refused native PostgreSQL PITR scheduling and backup commands on this Hobby workspace with “only available for Pro workspaces.” Production uses the private `postgres-backup` cron service (`e649f4b6-5d51-40e2-ae8a-28074234d7db`), scheduled daily at **02:00 UTC**. It uses the Dockerfile builder, restart policy `NEVER`, and one replica in `europe-west4-drams3a`. It uploads a compressed PostgreSQL custom-format dump under `postgres/`, using a timestamp and UUID for each key. The dump is written to temporary disk and checked for a readable archive catalog before upload. The job bounds its dump and upload time and exits after each run. A healthy daily schedule gives approximately 24 hours of data-loss exposure. Take and verify an on-demand dump before an irreversible migration.

| Variable                                      | Production value                                                |
| --------------------------------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`                                | `${{Postgres.DATABASE_URL}}`, the private PostgreSQL connection |
| `BACKUP_BUCKET`                               | `media-crawler-pg-backups`                                      |
| `BACKUP_S3_ENDPOINT`                          | `https://t3.storageapi.dev` (virtual-hosted addressing)         |
| `AWS_DEFAULT_REGION`                          | `auto`                                                          |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Railway bucket credentials with full bucket access              |
| `RAILWAY_DOCKERFILE_PATH`                     | `deploy/postgres-backup.Dockerfile`                             |

The private Railway bucket is Tigris-backed, in region `ams`, with versioning off. It shares a Railway failure domain with PostgreSQL, so an off-platform copy is still open. The live lifecycle policy was installed and read back with 14-day expiration for `postgres/`. Tigris rejected the [AWS S3 example policy](../deploy/postgres-backup-lifecycle.json) with “Lifecycle only supports expiration rule.” The live policy has no multipart-abort action. The 67,220-byte first dump was below the image's AWS CLI default 8 MiB multipart threshold. Revisit multipart cleanup if dump sizes approach that threshold.

The image uses PostgreSQL 18 tools. Update the client image before upgrading production past that major. The database role needs to read all app schemas and data. A dump includes the Drizzle journal and durable app tables. Provision roles and credentials separately. Redis, deployment variables and MinIO image bytes are outside the dump.

### Production verification and follow-up

On 2026-12-09, the owner deployed the service with `railway up` from PR #66 at `6f70236`, while the Dockerfile was still awaiting merge to `main`. A manual `railway cron run` exited in 3 seconds and uploaded `postgres/20261209T092055Z-f98fa730-5adc-42aa-9bcd-48e69ceaca07.dump` (67,220 bytes). The image's `restore` command exited 0 against disposable PostgreSQL 18. The restored journal had all 12 repository migrations. Counts were 30 Posts, 30 `user_posts`, 34 `image_assets`, two Sources, two subscriptions and one user. The disposable copy was destroyed afterwards.

After the PR reaches `main`, connect the existing service to GitHub `main` through the dashboard or a reviewed `railway config apply`. The read-only `railway config plan --environment production` on 2026-12-09 showed 0 to add, 2 to change and 0 to destroy. Both changes were on `postgres-backup`, for its GitHub source and its build watch patterns. The API's 4 CPU and 4,000,000,000-byte memory limits and the existing backup bucket are included in IaC.

Confirm the first scheduled 02:00 UTC run, arrange a freshness alert when no completed dump is younger than 26 hours, and decide where to keep an off-platform copy.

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

For incident cutover, pause app writers and outbound jobs, retain the affected database for investigation if feasible, and validate the recovered database before changing the API connection. After changing it, rebuild the search index ("Global search" above): the restored database counts its changes from an earlier number, so the old index would ignore later edits and keep copies of Posts that are gone. Reconcile accounts erased since the snapshot and delivery state since the snapshot before resuming access or sending mail. Start the compatible app revision and verify readiness, then resume workers. Review Redis separately for stale jobs. [ADR 0002](adr/0002-erase-deleted-accounts.md) covers erasure.

## Image archive capacity

The [image-origin rules](../packages/api/src/domain/images/imageOrigins.ts) select up to one Source image and up to 21 distinct images per Post (one main image and 20 inline images) per archive request. Since #80 the [processor](../packages/api/src/infrastructure/images/sharpImageProcessor.ts) keeps no original bytes, only the WebP sizes (quality 80, never enlarged, animation preserved) an image's use needs: 160 and 480 px for artwork, 1200 px for inline images, all three when the use is unknown; sizes an image is no wider than share one file. An image is archived once and never again to add sizes. Each input is capped at [10 MiB](../packages/api/src/infrastructure/images/guardedImageFetcher.ts) before processing. A Post can therefore contribute up to 2 artwork objects and 20 inline objects (more only for an image of unknown use), and a Source two artwork objects. These are per-request maxima. Repeated artwork changes can accumulate over time.

For estimates, sum the file sizes for each unique content hash across the Source and its Posts. Measured on 2026-12-10: a YouTube `mqdefault` thumbnail stores about 6 KiB, a 640 px Spotify cover about 32 KiB and a large article image about 76 KiB, so a 21-image Post adds about 1.5 MiB. After deploying #80, run `pnpm --filter api images:prune` once (see the [API README](../packages/api/README.md#image-archive)) to delete the originals stored before it and point duplicate copies at one file (the duplicate objects stay, since their URLs were already sent out). Run it with an identity that has GetObject, DeleteObject and ListBucket on the bucket (without ListBucket, AWS S3 answers a GET for a missing object with AccessDenied instead of NoSuchKey, and prune would stop on it; a wrong bucket or missing permission stops it with an error; it can be stopped and rerun at any point without losing queued deletions), and check on the first run that the store accepts its DeleteObjects requests (the AWS SDK sends a CRC checksum that older MinIO releases may refuse). WebP output sizes depend on content and frame count, so measure the bucket for actual capacity. URLs are deduplicated and binary-identical images share content-hash keys across Posts and Sources. A bucket listing cannot assign shared objects exclusively to any one Post or Source.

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

## Error tracking and operational alerts

Create separate **Node.js** and **Browser JavaScript** projects in Sentry. Use their DSNs on the matching Railway services. Each SDK loads only with its DSN configured.

| Service | Variable                    | Value                                                                                                |
| ------- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `api`   | `SENTRY_DSN`                | Node project DSN, set at runtime                                                                     |
| `api`   | `SENTRY_ENVIRONMENT`        | Optional override. Defaults to `NODE_ENV` or `development`.                                          |
| `api`   | `SENTRY_RELEASE`            | Optional commit SHA override. Defaults to `RAILWAY_GIT_COMMIT_SHA` when Railway provides it.         |
| `api`   | `METRICS_TOKEN`             | Optional random bearer token, at least 32 characters. Generate one with `openssl rand -hex 32`.      |
| `web`   | `PUBLIC_SENTRY_DSN`         | Browser project DSN, embedded in the static build                                                    |
| `web`   | `PUBLIC_SENTRY_ENVIRONMENT` | Defaults to `production` in the Docker build.                                                        |
| `web`   | `PUBLIC_SENTRY_RELEASE`     | Optional commit SHA override. Defaults to the Docker build's `RAILWAY_GIT_COMMIT_SHA` when provided. |

Redeploy both services after setting the DSNs. Browser variables take effect on rebuild. Releases fall back to `unknown` when there is no commit SHA. If that occurs on Railway, set the release override to the deployed commit SHA and update it on each deploy. The production CSP allows the browser project’s ingest origin, `https://o4512570889666560.ingest.de.sentry.io`. If the project moves to another ingest origin, update `connect-src` before switching DSNs. The API only needs outbound HTTPS to its ingest host.

Sentry receives fixed error labels, release and environment, status codes, registered API route templates, job and platform names, and stack line/column numbers. Exception text, frame paths, requests, breadcrumbs and user fields are discarded, including sign-in codes and tokens wherever they appeared. Stack coordinates can identify a failure within a release. Use Railway logs and Bull Board for diagnosis. Sentry captures browser exceptions and unhandled rejections, plus errors handled by SvelteKit's client error hook. The API reports thrown and explicit 5xx responses and job failures, including retryable attempts.

Create [Sentry issue alerts](https://docs.sentry.io/api/monitors/create-an-alert-for-an-organization/) in the `production` environment and send them to the owner's verified email:

- **Dead-lettered jobs** (Node project, `signal=job_dead_lettered`). Notify on a new issue or regression and on another occurrence, with a 30-minute notification interval. This includes Email jobs that exhaust their retries. A retryable `job_attempt_failed` stays in Sentry for diagnosis.
- **Failed email** (Node project, `signal=email_delivery_failed`). Use the same rule. This covers direct mail provider failures and notification or Digest deliveries marked failed without a remaining retry, including when reconciliation marks them failed.
- **Search** (Node project, `signal` is `search_index_unavailable`, `search_index_behind` or `search_index_outdated`). Notify on a new issue or regression and on another occurrence. Each comes at most hourly per API replica. What to do is in "Global search" above.
- **Platforms** (Node project, `signal=platform_failing`; the `platform` tag names it, one issue per platform). Notify on a new issue or regression and on another occurrence. It comes at most every six hours for a platform, from all API replicas together. What to do is in "Platforms" below.
- **API 5xx** (Node project, `signal=request_5xx`). Notify when an issue is seen more than five times in an hour, with a 30-minute notification interval.
- **Process and browser errors** (both projects, `signal=unhandled_error`, and `process_startup_failed` on Node). Notify on new issues and regressions.

Verify the alert recipient with Sentry's test action. After deploying, visit production and use the browser console to throw a fixed, non-sensitive test exception with `setTimeout(() => { throw new Error('Production telemetry smoke test') }, 0)`. Confirm the Browser event has the expected release and environment. Verify the Node path with a controlled failure on a staging or local stack using a separate test environment. Resolve the test issues after verification.

### Queue and delivery metrics

Set `METRICS_TOKEN` to enable `GET /api/metrics`. Requests without the matching `Authorization: Bearer …` header receive 404. Fetch it over HTTPS from an authorized scraper or operator shell:

```bash
curl -fsS -H "Authorization: Bearer ${METRICS_TOKEN:?set the metrics token}" \
  https://web-production-f949fa7e.up.railway.app/api/metrics
```

`media_crawler_dead_letter_jobs` counts retained failures per BullMQ queue. `media_crawler_email_deliveries` counts durable PostgreSQL rows by `pending`, `sending` and `failed`. Failed rows reflect terminal delivery state and stay counted until the data changes. Investigate sustained pending or sending growth across multiple reconciliation intervals. Missing Redis or email series mean those counts could not be read. Each authorized scrape checks Redis and runs one grouped query over the existing email status index. A one-minute scrape interval is enough for these queues. Use a single scrape target for the shared counts across replicas.

### Platforms

`media_crawler_source_refreshes{platform,result}` in the same answer counts the refreshes of the last 24 hours, by platform (`rss` is every Source without one) and by how they ended: `worked`, or why not.

| Result         | What happened                                                                              |
| -------------- | ------------------------------------------------------------------------------------------ |
| `blocked`      | The platform refused us (401, 403 or another 4xx).                                         |
| `rate-limited` | It says we ask too often (429). The app waits as long as it asks.                          |
| `not-found`    | The account is gone, or no longer public. For most Sources at once: its addresses changed. |
| `site-error`   | The platform itself failed (5xx).                                                          |
| `unreadable`   | It answered with something we can't read: its page or answer changed.                      |
| `no-answer`    | A timeout or a broken connection.                                                          |
| `ours`         | Our key, configuration or storage.                                                         |

```bash
curl -fsS -H "Authorization: Bearer ${METRICS_TOKEN:?set the metrics token}" \
  https://web-production-f949fa7e.up.railway.app/api/metrics | grep 'source_refreshes.* [1-9]'
```

**When `platform_failing` arrives**, most of that platform's Sources tried in the last six hours failed. The counts above say why. `blocked`, `rate-limited` and `unreadable` do not pass by themselves.

**To switch a platform off**, set `PLATFORMS_OFF` on `api` to its name, or to several separated by commas, and redeploy the running version; no new release is needed. The names are `youtube`, `spotify`, `bluesky`, `telegram`, `soundcloud`, `bandcamp`, `vimeo`, `twitch`, `mastodon` and `medium`. The API doesn't start with an unknown name, and the error lists the known ones. While a platform is off:

- its Sources aren't checked, refreshed by readers or loaded further back, and readers who add or refresh one are told that the platform is paused;
- Subscriptions and stored Posts stay, and no Source fails or becomes unreachable;
- `platform_failing` isn't sent for it.

Remove the name and redeploy to switch it on. Its Sources come back over about three hours, not all at once, and their older Posts go on within the hour. Feeds that readers follow as plain RSS, such as a SoundCloud or Vimeo RSS link, count as `rss` and aren't switched off with the platform.

**Once a platform works again**, Sources that became unreachable meanwhile stay so until a reader refreshes them. To try them all, run `node dist/infrastructure/sources/retrySources.js telegram` (any of the names, or `rss`) in an `api` container, as for the search rebuild above. It spreads the checks over up to three hours and prints how many Sources and stopped loads of older Posts it changed.

**Every Monday** the `Platforms` workflow (`.github/workflows/platforms.yml`) reads one known public account on each platform, so a changed page is noticed even where few Sources are followed. A failed run is the notice: its log has a line for each platform. Start it by hand with "Run workflow" once it is on the default branch. It reports YouTube and Spotify as skipped until the repository has the Actions secrets `YOUTUBE_API_KEY`, `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`. A platform may refuse GitHub's servers and still work from ours: compare with `media_crawler_source_refreshes` before switching it off.

### External readiness monitor

In [UptimeRobot](https://uptimerobot.com/free-uptime-monitoring/), create a keyword monitor for `https://web-production-f949fa7e.up.railway.app/api/health/ready`. Require the exact case-sensitive keyword `"ready"` (including quotes). Set a five-minute interval and enable down and recovery notifications to the owner's verified email. Its free plan supports this body check and email notifications. The public check exercises Caddy, the API and PostgreSQL, and also detects Redis degradation, which the API deliberately reports as HTTP 200 with `"status":"degraded"`. Keep Railway's deployment probe alongside it.

Verify the target from an external shell and confirm the monitor reports Up:

```bash
curl --fail --silent --show-error --max-time 10 \
  https://web-production-f949fa7e.up.railway.app/api/health/ready |
  jq -e '.ok == true and .status == "ready" and .redis == "up"'
```

## Edge security

Caddy serves HSTS for one year, blocks framing with CSP and `X-Frame-Options`, sets
`nosniff`, sends the origin on cross-origin navigation from HTTPS, and disables
camera, microphone and geolocation. Configure additional production CSP origins
in `deploy/web.Caddyfile`. The Docker build hashes the inline theme initializer and
SvelteKit bootstrap from the exact fallback served by Caddy.

The CSP denies resource loads by default. It allows self-hosted application assets,
the manifest, the push service worker, `/media` and the same-origin `/api` SSE stream, HTTPS image hosts for feed artwork,
and data images for bundled artwork. It permits style attributes used by the app
and allows the YouTube and Spotify player frames and script origins. Spotify
also uses oEmbed requests to open.spotify.com from the page. Its iframe API
loads `embed-cdn.spotifycdn.com`, which currently serves an eval-based bundle.
The main document therefore permits string evaluation for player compatibility.
Remove `'unsafe-eval'` once testing confirms the provider bundle no longer needs it.
Inline scripts in the main document require a build hash.

Twitch's script would tell Twitch the full address of the open page.
`packages/web/src/lib/reader/players-twitch.ts` writes the player frame's address
itself, so no page of the app needs an exception to the framing rules.

Caddy takes the client IP from `X-Real-IP` on trusted peers and passes a single
`X-Forwarded-For` value to the private API. Railway replaces caller-supplied values
on public HTTP ingress. Caddy defaults to private and shared carrier-grade peer
addresses, and `EDGE_PROXY_RANGES` overrides this list with space-separated CIDRs.
Railway does not guarantee exclusive or stable ingress peer ranges. Private
services can reach the same Caddy listener and bypass Railway's header cleanup,
so keep the application services in a trusted environment and keep TCP ingress
off. Verify that production sign-in requests from separate public IPs still reach
the API with distinct client IPs after changing the proxy configuration. Seeing only
a proxy IP indicates that the immediate peer is outside the configured ranges.
[Railway's forwarding contract](https://station.railway.com/questions/official-x-real-ip-trust-guarantees-for-baaf8ac9)

Run the browser checks against the production image locally:

```sh
docker build -f deploy/web.Dockerfile -t media-crawler-web .
docker run --rm -p 127.0.0.1:5189:8080 -e API_HOST=127.0.0.1 media-crawler-web
# In another terminal, with Playwright Chromium installed:
UI_SERVER=caddy UI_TEST_PORT=5189 pnpm test:ui security-headers.spec.ts legal.spec.ts
```

These browser checks use deterministic API and player fixtures. The CSP smoke
test checks the headers and browser violations during full document loads.

## Crawler identity and request limits

The Source and image transports send
`MediaCrawler/1.0 (+<WEB_ORIGIN>/privacy)`. Publish the operator contact there
before using the draft as a production notice. Only HTTPS show pages on
`open.spotify.com` use the compatibility agent `Mozilla/5.0`. Spotify delivered
HTTP 200 and a metadata-only shell to both the identified crawler and the
browser-prefix-plus-crawler agent, while the legacy agent returned the episode
state. The transport applies the exception individually on each redirect hop.

Automatic refresh is serialized across workers, scheduled per Source and slows
down when the Source stays quiet. Failed requests back off and honor valid
`Retry-After` on feed and provider responses. After 14 failed automatic
refreshes in a row (about three days) a Source is unreachable: the crawler
leaves it alone until a reader refreshes it. Failures on our side (a refused
key, a used-up quota, storage, or an outage in which no Source answers) never
count, so polling resumes by itself. A Source's manual refresh has a
five-minute cooldown and also honors the provider retry time. Image downloads
use a bounded, deduplicated queue and handle HTTP 429 as retryable. The crawler
fetches reader-selected public Sources, their linked artwork and, for feeds that
send only summaries, the pages of the Posts readers open or save. It does not
currently parse `robots.txt` or enforce per-host quotas across different Sources.

## Legal copy

Sign-in, Settings, and Digest and Notification email footers link to `/privacy`
and `/terms`. Both pages are marked as drafts. Before public roll-out, replace the
visible TODOs with the controller and operator identities, postal and email
contacts, effective date, governing law and jurisdiction, legal bases, retention
periods, Resend processing locations and transfer safeguards, and the supervisory
authority's details. Confirm the backup schedule before stating a backup retention
period.
