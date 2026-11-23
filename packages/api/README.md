# API

From the repository root, use `pnpm api:dev` to run the API and `pnpm --filter api test` to run its tests. Run `pnpm --filter api exec tsc --noEmit` to check types.

Domain modules own Source identity and freshness, sign-in lifecycle decisions, and Post read-state policies. Application modules coordinate effects through injected dependencies. Infrastructure adapters handle PostgreSQL, DNS, HTTP, and feed parsing.

Source refresh fetches outside the transaction, then stores the Source, Posts, and subscriber UserPosts in one transaction. Preview and crawl use the same operation. New subscriptions begin caught up; refresh adds missing unread UserPosts without overwriting existing read states.

Tests exercise supported module interfaces. Stateful in-memory repository adapters make scenarios deterministic; their transaction tests do not establish PostgreSQL adapter behavior. Changes to database transaction semantics require verification against PostgreSQL as well.

Account export and erasure (ADR 0002) both run from one user data inventory, `src/infrastructure/accounts/userDataInventory.ts`. To add a table that holds user data, add its inventory entry (export section or exclusion reason, plus erasure) and its seed rows in `src/test/support/accountDataFixtures.ts`. The guard tests fail until both exist. If the change alters an existing section's shape, update `EXPORT_COLUMNS` in the PostgreSQL test and bump `ACCOUNT_EXPORT_FORMAT_VERSION`.

## Redis, jobs and events

Redis coordinates API instances; PostgreSQL stays the source of truth. `src/infrastructure/redis/` opens connections per role (`command` and `producer` fail fast while Redis is down, `worker` and `subscriber` wait and reconnect) and accepts `redis://`, `rediss://` and `redis+sentinel://` URLs. Sign-in rate limits use the Redis store and fail closed (503); account export limits fail open.

Job, queue and event names live in `src/domain/events/catalog.ts`. `app.jobs` (`src/infrastructure/queue/jobRuntime.ts`) owns every BullMQ queue, worker and job scheduler: register handlers and schedules while the app loads, add work with `enqueue` and a `deterministicJobId`, and keep handlers idempotent because a job can run again after a crash. A job that fails its last attempt stays in the failed set, the dead-letter state shown in Bull Board and counted by `/metrics`. Crawling and the per-minute digest tick are schedulers, so each tick runs on one instance.

`app.events` is an `EventBus` over one Redis pub/sub channel: every instance receives every event, delivery is best effort, payloads travel as JSON. Tests use `MemoryEventBus`. Redis-backed tests need Docker and skip without it.

## Image archive

Post thumbnails, Source images and inline article images are archived once into an S3-compatible bucket (`IMAGE_BUCKET*` settings; local MinIO from `just infra-up`). Without `IMAGE_BUCKET` and `IMAGE_PUBLIC_BASE_URL` the archive is off and every image stays on its provider URL.

- Ingest: `refreshSource` asks `ImageArchiveRequests` for the Source image and the images of newly stored Posts. `requestImageArchive` registers a pending `image_assets` row and adds one `image.archive` job per origin URL (`archiveJobId`). Queuing failures are logged, not thrown.
- Fetch: `infrastructure/images/guardedImageFetcher.ts` is the SSRF boundary. Every connection resolves through `guardedLookup`, so the socket connects only to checked addresses (`addressPolicy.ts`: public unicast only). Literal IP hosts are checked directly, redirects are followed by hand with the same checks on every hop, and bodies are limited to 10 MB of declared image types with timeouts. Do not fetch provider images any other way.
- Process: sharp checks the real format (JPEG, PNG, WebP, GIF, AVIF) and a 40-megapixel limit, then writes 160/480/1200 px WebP plus the original under `images/<hh>/<sha256>/<variant>.<ext>` with `Cache-Control: public, max-age=31536000, immutable`. The bucket (or a CDN in front of it) serves them at `IMAGE_PUBLIC_BASE_URL`.
- Failures: `ImageRejected` (blocked address, oversize, not an image, 4xx, undecodable) marks the asset failed for good; other errors are retried with backoff. Failed and pending assets keep the provider URL.
- Responses: `application/images/archivedImages.ts` batch-loads ready assets (`withArchivedImages`, one query per request), attaches `archivedImage` to Posts and Sources and rewrites inline `<img src>`; `ownImageUrl` picks the variant. Readers only load https images, so an http public base is never offered to them. The web sanitizer in `packages/web/src/lib/reader/html.ts` remains the security boundary for article HTML.
- Backfill: the `image.backfill` schedule runs daily at 03:30 UTC. Each step queues one batch (Sources and stale pending assets first, then Posts by id) and queues the next step with a delay and a deterministic id, waiting while the archive queue is backed up.
