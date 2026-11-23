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

To add an email kind, implement `EmailTemplate<K>` (`src/application/delivery/deliveryDeps.ts`) and register it in `emailTemplates` (`src/infrastructure/mail/templates/index.ts`). Build HTML with the escaping `markup` helper from `templates/html.ts`. Unsubscribe links are signed tokens handled by the public `/unsubscribe` routes (`src/api/unsubscribe.ts`); `API_PUBLIC_URL` sets the origin of the one-click link and defaults to `WEB_ORIGIN`.
