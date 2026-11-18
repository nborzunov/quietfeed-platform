# Media Crawler

## Purpose and scope

A reader for shared RSS, YouTube, and Spotify sources, intended for mindful consumption without recommendation feeds.

## Current working state

Reader organization and refresh controls for [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6) are implemented on `feat/reader-organization-refresh` and awaiting review in [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7). The owner confirmed the consolidated scope and test seams. The implementation was moved off local main before publication; local main matches origin/main. Verified: 59 API tests including PostgreSQL concurrency/persistence, 11 web tests, both typechecks, and production build under Node 24. Desktop/mobile visual checks used isolated fixture data; no deployment or production-timezone verification was performed. Standards and Spec reviews have no outstanding findings.

Previous management handoff (historical):

Owner-confirmed portfolio state: **Active** (2026-11-18). Management documentation is published in an open draft PR; application main remains unchanged. [Project board](https://github.com/users/nborzunov/projects/10) has Backlog, Ready, In progress, Blocked, Done and a Phase field. Application phase remains unconfirmed. The application snapshot below describes the checkout before the management commit.

At continuation start, main was clean at dcaf88c after merged PR #1; the management branch remains based on the already-merged refactor. An unrelated README.md edit appeared during this session and is preserved without staging. Before the original setup, the checkout was clean on `refactor/deepen-modules-and-state` at `5d6a565` (domain ownership, UI state, and interface-test refactor). The README describes authentication, feed kinds, and scheduled fetching as implemented; those are documentation claims, not behavior verified in this session. The API README explicitly says its in-memory transaction tests do not establish PostgreSQL adapter behavior. No application tests or builds were run for this documentation-only setup.

## Current phase and iteration

Current development phase: unconfirmed. Current management setup iteration: [Make project switching reliable](https://github.com/nborzunov/media-crawler-app/milestone/1); [iteration review](https://github.com/nborzunov/media-crawler-app/issues/3). Application iteration remains unconfirmed. GitHub CLI verified repository access on 2026-11-18; Projects access is verified; open issues were imported and the handoff-review issue is Ready. Auto-add (is:issue is:open), initial Backlog, and closed-to-Done workflows are enabled and behavior-verified on 2026-11-18; see [automation verification](https://github.com/nborzunov/media-crawler-app/issues/5). Existing application milestones and issues are preserved.

## Where to resume

Next concrete action: review [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7) against [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6). Application phase and iteration remain unconfirmed.

Existing Ready handoff issue: [Review the project handoff and choose the next development outcome](https://github.com/nborzunov/media-crawler-app/issues/2). Review the documentation PR and current working tree, then reconcile existing issues and roadmap before selecting application work. This issue is Ready on the linked project board. For Paused projects, this is the resume action when the owner restarts work.

Relevant files: `packages/api/README.md`, `packages/api/src/application/sources/refreshSource.ts`, `packages/api/src/infrastructure/`, `packages/web/src/`, `justfile`.

Unresolved questions: Which application development phase and outcome iteration should follow the handoff review? Board automation is verified; evidence: [automation verification](https://github.com/nborzunov/media-crawler-app/issues/5).

## Important decisions

Keep domain rules in domain modules and UI state outside presentation components, as required by AGENTS.md. Shared Source / Post data and per-user UserPost state remain distinct. Preserve the glossary below. Repository issues hold task checklists; this file is a handoff. See [management conventions](docs/project-management.md).

## Local run and checks

Install with `pnpm install`. Start PostgreSQL with `docker compose up -d`, then `pnpm db:migrate` after it is ready. Run `pnpm api:dev` and `pnpm dev` separately. Checks: `pnpm check`, `pnpm build`, `pnpm --filter api test`, `pnpm --filter api exec tsc --noEmit`. See `justfile` for database readiness and migration recipes. Commands were read from repository files, not executed in this review.

## Deployment and infrastructure

No repository-to-Railway mapping was verified. The `kino` service exposes no configured source repository; its name is insufficient evidence. Do not record it as this app.

## Last reviewed

2026-11-18 — Published implementation PR #7 from a feature branch, restored local main to origin/main, and recorded the verified implementation checks and limitations above. The earlier management review follows for history.

2026-11-18 — GitHub CLI authenticates as nborzunov and reads this private repository. Open issues, labels, all milestones, default branch (main), and discussion setting (disabled) inspected. Management setup milestone and review created; application development phase remains unconfirmed. Projects access works, all open issues are imported, and the next handoff-review issue is Ready. Portfolio state is owner-confirmed above. Built-in auto-add, initial Backlog, and closed-to-Done are enabled and verified; evidence: [automation verification](https://github.com/nborzunov/media-crawler-app/issues/5). No application tests/builds or live behavior checks run in this continuation. Railway evidence above is from the earlier review.

A reader for feeds shared across users.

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
A user following a Source. Existing Posts start read when the user subscribes.

**UserPost**:
A user's read state for a shared Post. Newly discovered Posts start unread for existing subscribers; refreshing a Source preserves existing read states.

**Sign-in challenge**:
A single-use email code with an expiry, resend cooldown, and failed-attempt limit.
