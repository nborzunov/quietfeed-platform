# API query follow-ups

Reviewed on 2026-11-24 after the query and session changes. The counts below come from tracing the current code and exclude session authentication, transaction commands and optional image enrichment unless stated otherwise. Production query plans and latency remain unmeasured. Use the project board and repository issues to schedule work from these findings.

## Live event Subscription reloads

Each heartbeat can launch one PostgreSQL read per connected user whose Subscription list is stale. Tabs share the list within an API instance. Many stale users on the same instance can still send queries to the pool together.

Batch stale user IDs in bounded groups and select just the active Subscription links. Keep the per-user cache, prompt invalidation after subscribe or unsubscribe, and the reload hint for changes made through another instance. Cover concurrent invalidation and users disconnecting while a batch is in flight. This is the highest remaining query fan-out. [Realtime hub](../packages/api/src/application/realtime/realtimeHub.ts#L173)

## Digest detail and history

`GET /digests/:digestId` takes five base queries for an existing Digest. It reads the header and ordered Post references, then loads Posts, Sources and current UserPost state in three batches. An ownership-scoped join could reduce round trips. Preserve stored Post order, grouping by Source, and the rule that a missing UserPost counts as read. Keep image archive lookup batched. [Digest detail](../packages/api/src/application/digests/readDigests.ts#L63) · [Digest repository](../packages/api/src/infrastructure/digests/postgresDigestRepository.ts#L70)

`GET /digests` uses one statement with an indexed membership count per Digest row. Measure plans on representative Digest sizes before changing it. The tick already batches the scheduling lookup across users. Each user who is due still reads eligible Posts and writes independently so one user's failure stays isolated. [Digest history query](../packages/api/src/infrastructure/digests/postgresDigestRepository.ts#L13) · [Digest tick](../packages/api/src/application/digests/generateDigests.ts#L96)

## Account data export

`GET /account/export` runs ten base queries for an account with Subscription records. Eight read export sections. The shared scope also loads the user's Source links and other users' Subscription rows for those Sources. Only erasure uses the exclusivity result.

Build the export scope from the user's Source links and reserve the exclusivity lookup for erasure. Keep the shared data inventory and its coverage of retained entities. If export latency still matters, measure the individual sections and the cost of serializing large exports. The OPML endpoint separately makes two batched reads for active Subscriptions and their Source metadata. [Account data store](../packages/api/src/infrastructure/accounts/postgresAccountDataStore.ts#L15) · [Data inventory](../packages/api/src/infrastructure/accounts/userDataInventory.ts#L43) · [OPML data](../packages/api/src/application/accounts/exportAccount.ts#L22)

## Notification feed refresh

The client refreshes the first page and the unread badge through separate requests, each with its own session query. A response that includes the badge count with the first page could save an HTTP round trip and one session lookup. Keep the smaller count endpoint for count-only polling and preserve the client's handling of newer live count updates. [Feed refresh](../packages/web/src/lib/notifications/feed.ts#L88) · [Notification routes](../packages/api/src/api/notifications.ts#L99)

## Timeline and manual refresh

The timeline computes Post counts and latest publication dates in one pass, but it still reads a publication value per matching Post. If that scan becomes material, normalize publication dates before moving the latest-date aggregate into SQL. Preserve ordering for legacy RFC dates, ISO dates and undated Posts. [Timeline read](../packages/api/src/application/timeline/getTimeline.ts#L50) · [Publication query](../packages/api/src/infrastructure/posts/postgresPostRepository.ts#L40)

`POST /feed/refresh` still reads the Source after the refresh to build its response. Return the refresh result's Source state if profiling justifies removing that round trip. Verify the existing Subscription check and the state returned when refreshes overlap or are skipped. [Manual refresh route](../packages/api/src/api/feed.ts#L165)

## Subscription Settings reads

The Settings list loads active Subscriptions and their Source metadata in two batched reads. A joined read projection could combine them. Turning Notify on without an explicit Email choice still reads current state to apply the existing default rule. Preserve that behavior and the saved Email choice when changing the write. [Subscription Settings](../packages/api/src/application/settings/notificationSettings.ts#L93)
