# Media Crawler

## Purpose and scope

A reader for shared RSS, YouTube, and Spotify sources, intended for mindful consumption without recommendation feeds.

## Current working state

Owner-confirmed portfolio state: **Active** (2026-11-18). The architecture refactor is merged in [PR #1](https://github.com/nborzunov/media-crawler-app/pull/1). Management documentation was merged in [PR #4](https://github.com/nborzunov/media-crawler-app/pull/4).

Reader organization and refresh controls for [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6) are implemented on `feat/reader-organization-refresh` and awaiting review in [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7). The owner confirmed the consolidated scope and test seams. The implementation was moved off local main before publication; local main matches origin/main. Verified: 59 API tests including PostgreSQL concurrency/persistence, 11 web tests, both typechecks, and production build under Node 24. Desktop/mobile visual checks used isolated fixture data; no deployment or production-timezone verification was performed. Standards and Spec reviews have no outstanding findings.

UI review follow-up (2026-11-19): refined the existing reader with shared header search/filter/sort controls, styled filter switches, compact Kind tabs, contextual Post options, filled Favorite/Later states, and relative refresh status with formatted timestamps. Favorites and Later follow Subscriptions in navigation. Verified 11 web tests, zero Svelte/typecheck errors or warnings, and the production build under Node 24; desktop and 390px mobile fixture checks covered both themes, filtering, sorting, empty search, read actions, and Later removal/re-addition. No API changes or API test rerun. The Svelte autofixer still flags the existing sanitized article `{@html}` rendering; its DOMPurify boundary was inspected. Temporary QA servers/config/data were removed. [Handoff review #2](https://github.com/nborzunov/media-crawler-app/issues/2) was verified Ready on the board. The UI follow-up has not had a separate code-review skill pass.

## Current phase and iteration

Application phase and iteration: unconfirmed. Management iteration: [Make project switching reliable](https://github.com/nborzunov/media-crawler-app/milestone/1); [iteration review #3](https://github.com/nborzunov/media-crawler-app/issues/3).

[Project board](https://github.com/users/nborzunov/projects/10): Backlog, Ready, In progress, Blocked, Done, plus Phase. Auto-add, initial Backlog, and closed-to-Done workflows were verified on 2026-11-18; see [automation verification #5](https://github.com/nborzunov/media-crawler-app/issues/5). [Handoff review #2](https://github.com/nborzunov/media-crawler-app/issues/2) was last recorded as the unblocked Ready issue.

## Where to resume

Next action: review [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7) against [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6). Acceptance checklists belong in the issue.

Settled behavior decisions:

- Resubscription preserves prior read states; Posts discovered while unsubscribed start read. First subscriptions start existing Posts read.
- Post title search applies within the current Source/Favorites/Later view.
- Sorting/filter preferences persist in the browser, not across devices; search text remains local to the view.
- In Post details, an unfollowed Source label is gray, has an explanation, and opens Subscribe. Saved Posts remain accessible.
- Retention reasoning is recorded in [ADR 0001](docs/adr/0001-retain-removed-domain-entities.md).

The implementation adds adaptive refresh scheduling, shared manual cooldown, and retained Subscriptions. Daily reset uses the server runtime timezone; the deployment runtime timezone remains unverified.

Relevant files: `packages/api/README.md`, `packages/api/src/application/sources/refreshSource.ts`, `packages/api/src/infrastructure/`, `packages/web/src/`, `justfile`.

Unresolved: selection of the application phase and outcome iteration. [Handoff review #2](https://github.com/nborzunov/media-crawler-app/issues/2) tracks the broader project handoff.

## Important decisions

Domain modules own business rules; presentation uses a separate UI state module or container. Shared Source/Post data remains distinct from per-user UserPost state. Repository issues hold task checklists; this file holds the handoff. See [management conventions](docs/project-management.md).

## Verification and remaining gaps

Issue #6 passed 59 API tests, including PostgreSQL attempt persistence and concurrent refresh checks, 11 UI state tests, both typechecks, and the web production build under Node 24. Desktop and mobile visual checks used isolated fixture data. These checks were run during implementation, not rerun for this documentation-only reconciliation. Live PostgreSQL rollback remains unverified; the integration coverage establishes attempt persistence and coalescing rather than general rollback behavior.

The retrospective found no checked-in CI workflow or active default local Git hooks. Root check/build commands cover only web, and web tests use an explicit file list. These are improvement candidates, not implemented guardrails.

## Local run and checks

Install with `pnpm install`. Start PostgreSQL with `docker compose up -d`, then `pnpm db:migrate` after it is ready. Run `pnpm api:dev` and `pnpm dev` separately.

Checks: `pnpm check`, `pnpm build`, `pnpm --filter api test`, `pnpm --filter api exec tsc --noEmit`, `pnpm --filter web test`. See `justfile` for database readiness and migration recipes.

## Deployment and infrastructure

No repository-to-Railway mapping is verified.

## Last reviewed

2026-11-19 — Addressed owner UI feedback on the feature branch for PR #7. Web checks and isolated desktop/mobile interaction checks passed; the earlier API verification remains unchanged. Next action: owner review of PR #7. Application phase and outcome iteration remain unconfirmed; management milestone and Ready handoff issue remain linked above.

## Language

**Source**:
A feed shared by every user who follows it. Its address is an RSS link, a YouTube channel, or a Spotify show.
_Avoid_: Feed address, subscription

**Kind**:
What a source carries. A YouTube channel is video. A Spotify show is podcast. An RSS source is posts.
_Avoid_: Type, category, topic

**Post**:
One piece of content from a source. A video and a podcast episode are both posts.
_Avoid_: Item, entry

**Subscription**:
A user following a Source. First-time subscriptions start existing Posts read; resubscriptions preserve prior read states and start Posts discovered during the unsubscribed period read.

**UserPost**:
A user's read state for a shared Post. Newly discovered Posts start unread for existing subscribers; refreshing a Source preserves existing read states.

**Favorite**:
A Post a user personally marks as a favorite, independently of its read state or continued Subscription to its Source. Represented by a heart.
_Avoid_: Bookmark, saved post

**Later**:
A personal collection of Posts intended for future consumption, independent of Favorites and read state. Posts remain until explicitly removed, including after unsubscribing from their Source; represented by a clock.
_Avoid_: Read later, queue, bookmark

**Sign-in challenge**:
A single-use email code with an expiry, resend cooldown, and failed-attempt limit.
