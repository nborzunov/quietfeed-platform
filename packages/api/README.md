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

## Live updates (SSE)

`GET /events` (`src/api/events.ts`) streams the signed-in user's bus events as server-sent events: each frame's `event:` is the bus event name and `data:` its JSON payload. `src/application/realtime/realtimeHub.ts` listens to the bus once per instance and routes by `eventAudience`: user events go to that user's streams, `source.refreshState` to users with an active Subscription to the Source. Each connected user's Subscription list is cached and reloaded every 30 s, after a subscribe or unsubscribe on this instance, and when one of the user's own events names a Source missing from it; routing never queries the database.

Every stream starts with a `ready` frame (`{resync, heartbeatMs}`) and sends `heartbeat` frames every 25 s; the frame types are in `src/api/eventsProtocol.ts`. The bus keeps no history, so a client that resumes (`Last-Event-ID` header or `?lastEventId=`) gets `resync: true` and must refetch its state. While Redis is down the endpoint answers 503 and open streams end, so clients fall back to polling. Streams end in `preClose` on shutdown. The local Caddy proxy flushes event streams (`flush_interval -1`), and responses carry `X-Accel-Buffering: no` for nginx-style proxies.

## Notification delivery

`app.notify.create({ userId, target })` (`src/application/notifications/createNotification.ts`, wired by `src/infrastructure/delivery/deliveryPlugin.ts`) stores a notification once per dedupe key and, when the user's channels allow email, its `email_deliveries` row in the same transaction. After commit it publishes `notification.created` and `unread.changed` and enqueues `email.deliver` with the job ID `deterministicJobId("email.deliver", deliveryId)`. Callers that write other rows atomically (a Digest) call `app.notify.record` inside their transaction and `app.notify.announce` after it commits.

`deliverEmail` checks the global Email mask and the item's own Email choice at send time, renders the kind's template inside the shared layout (`src/infrastructure/mail/templates/layout.ts`: unsubscribe action plus "Manage notifications"), sets `List-Unsubscribe` and `List-Unsubscribe-Post`, and sends with a provider idempotency key. It records sent, skipped (channels no longer allow it) or failed (last attempt, or no template). The `delivery.reconcile` scheduler re-enqueues deliveries still pending after two minutes; a duplicate job ID is dropped.

To add an email kind, implement `EmailTemplate<K>` (`src/application/delivery/deliveryDeps.ts`) and register it in `emailTemplates` (`src/infrastructure/mail/templates/index.ts`). Build HTML with the escaping `markup` helper from `templates/html.ts`. Unsubscribe links are signed tokens handled by the public `/unsubscribe` routes (`src/api/unsubscribe.ts`); `API_PUBLIC_URL` is the API's public base URL for the one-click link and defaults to `WEB_ORIGIN` + `/api`.

## New-Post notifications

A Post "starts unread" for a reader exactly when a refresh (scheduled crawl, manual refresh or preview) creates that reader's UserPost as unread: `UserPostRepository.addMissing` returns only the rows it inserted. Posts a reader already had, Posts that existed when they subscribed (created read) and Posts discovered while they were unsubscribed (created read on resubscription) never notify. Inside the refresh transaction, `newPostsHook` (`src/application/notifications/newPostNotifications.ts`) records a `new_post` notification per such Post for readers whose Subscription has Notify on, or one `new_posts_burst` when there are more than three (`domain/notifications/newPosts.ts`). The refresh lock and `ON CONFLICT DO NOTHING` mean a second instance crawling the same Posts creates nothing; notification dedupe keys back that up. After commit it publishes `posts.discovered` and `unread.changed` (`kind: "posts"`) for every reader with new unread Posts, then announces each notification.

The feed routes are in `src/api/notifications.ts` (contracts in `api/contracts/notifications.ts`). Marking a notification read, marking all read, and marking a Post read (`toggleUserPostRead`, which reads that Post's `new_post` notification but never a burst) publish `unread.changed` (`kind: "notifications"`). Email templates are `templates/newPost.ts` and `templates/newPostsBurst.ts`; when the image chain ends at the Kind icon they link the hosted PNGs in `packages/web/static/email/` on `WEB_ORIGIN`. Links open `/?source=<rssLink>&post=<postId>` or `/?source=<rssLink>&unread=1` (the reader turns its Unread filter on for `unread=1`).

## Image archive

Post thumbnails, Source images and inline article images are archived once into an S3-compatible bucket (`IMAGE_BUCKET*` settings; local MinIO from `just infra-up`). Without `IMAGE_BUCKET` and `IMAGE_PUBLIC_BASE_URL` the archive is off and every image stays on its provider URL.

- Ingest: `refreshSource` asks `ImageArchiveRequests` for the Source image and the images of newly stored Posts. `requestImageArchive` registers a pending `image_assets` row and adds one `image.archive` job per origin URL (`archiveJobId`). Queuing failures are logged, not thrown.
- Fetch: `infrastructure/images/guardedImageFetcher.ts` is the SSRF boundary. Every connection resolves through `guardedLookup`, so the socket connects only to checked addresses (`addressPolicy.ts`: public unicast only). Literal IP hosts are checked directly, redirects are followed by hand with the same checks on every hop, and bodies are limited to 10 MB of declared image types with timeouts. Do not fetch provider images any other way.
- Process: sharp checks the real format (JPEG, PNG, WebP, GIF, AVIF) and a 40-megapixel limit, then writes 160/480/1200 px WebP plus the original under `images/<hh>/<sha256>/<variant>.<ext>` with `Cache-Control: public, max-age=31536000, immutable`. The bucket (or a CDN in front of it) serves them at `IMAGE_PUBLIC_BASE_URL`.
- Failures: `ImageRejected` (blocked address, oversize, not an image, 4xx, undecodable) marks the asset failed for good; other errors are retried with backoff. Failed and pending assets keep the provider URL.
- Responses: `application/images/archivedImages.ts` batch-loads ready assets (`withArchivedImages`, one query per request), attaches `archivedImage` to Posts and Sources and rewrites inline `<img src>`; `ownImageUrl` picks the variant. Readers only load https images, so an http public base is never offered to them. The web sanitizer in `packages/web/src/lib/reader/html.ts` remains the security boundary for article HTML.
- Backfill: the `image.backfill` schedule runs daily at 03:30 UTC. Each step queues one batch (Sources and stale pending assets first, then Posts by id) and queues the next step with a delay and a deterministic id, waiting while the archive queue is backed up.
