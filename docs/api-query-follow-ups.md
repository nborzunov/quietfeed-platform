# API query follow-ups

Reviewed on 2026-11-24. Statement counts exclude session authentication, transaction commands and optional image enrichment. The plans below are from disposable PostgreSQL 18. Production query plans and latency still need measurement.

## Live event Subscription reloads

The hub reads stale audiences in sequential batches of up to 100 users, selecting only active Subscription links. Tabs still share the per-user cache. Subscribe and unsubscribe invalidate that user, and an event naming an unknown Source can still trigger a reload after a change on another instance. The hub discards a result invalidated during the read and drops results for disconnected users. A heartbeat test covers 120 stale users in two batches. [Realtime hub](../packages/api/src/application/realtime/realtimeHub.ts)

## Digest detail and history

`GET /digests/:digestId` reads the owned Digest, its ordered Posts, their Sources and current UserPost state in one base statement, down from five. A missing UserPost still counts as read. The image archive lookup remains batched. [Digest detail](../packages/api/src/application/digests/readDigests.ts) · [Digest repository](../packages/api/src/infrastructure/digests/postgresDigestRepository.ts)

`GET /digests` uses the period cursor as a bound on the history index and retains the exact cursor comparison. Plans on 240 Digests with 20, 150 or 800 Posts each used the history index and indexed membership counts for the returned page. The Digest tick still reads and writes eligible Posts independently for each due user so one failure stays isolated. [Digest tick](../packages/api/src/application/digests/generateDigests.ts)

## Account data export

`GET /account/export` uses nine base queries for an account with Subscription records, down from ten. It reads the user's Source links, including removed Subscriptions, and the same eight inventory sections. Account erasure still checks other users' Subscription history under the Source locks before deleting exclusive Sources. The OPML endpoint continues to export active Subscriptions. [Account data store](../packages/api/src/infrastructure/accounts/postgresAccountDataStore.ts) · [Data inventory](../packages/api/src/infrastructure/accounts/userDataInventory.ts)

## Notification feed refresh

The first page includes the unread count, so the client uses one HTTP request and one session lookup for refresh. The count-only endpoint remains available, including as a fallback when the client talks to an older API. Cursor pages skip the count. A newer live count still wins over the first-page response. [Feed refresh](../packages/web/src/lib/notifications/feed.ts) · [Notification routes](../packages/api/src/api/notifications.ts)

## Timeline and manual refresh

The timeline joins active Subscriptions to Sources and uses three base statements, down from four. Its publication read still returns one row per Post and applies the existing date parser and ordering in the API. The synthetic plan returned 16,000 rows across 40 Sources. Measure the publication scan on representative production workloads before adding normalized dates and moving aggregation into SQL. Preserve ordering for legacy RFC dates, ISO dates and undated Posts. [Timeline read](../packages/api/src/application/timeline/getTimeline.ts) · [Publication query](../packages/api/src/infrastructure/posts/postgresPostRepository.ts)

`POST /feed/refresh` returns the Source state produced or observed by the refresh and avoids the subsequent lookup. The active Subscription check still runs first. Overlapping requests can share the completed state, and skipped refreshes return the state already read under the lock. [Manual refresh route](../packages/api/src/api/feed.ts) · [Refresh](../packages/api/src/application/sources/refreshSource.ts)

## Subscription Settings reads

The Settings list loads active Subscriptions and Source metadata in one joined statement. The existing Notify write still consults saved state when turning Notify on without an explicit Email choice. [Subscription Settings](../packages/api/src/application/settings/notificationSettings.ts)
