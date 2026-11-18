# Media Crawler

## Purpose and scope

A reader for shared RSS, YouTube, and Spotify sources, intended for mindful consumption without recommendation feeds.

## Current working state

Management documentation is on local branch `chore/project-management-setup`, unpublished. The application snapshot below describes the checkout before the management commit.

The checkout is clean before this setup, on `refactor/deepen-modules-and-state` at `5d6a565` (domain ownership, UI state, and interface-test refactor). The README describes authentication, feed kinds, and scheduled fetching as implemented; those are documentation claims, not behavior verified in this session. The API README explicitly says its in-memory transaction tests do not establish PostgreSQL adapter behavior. No application tests or builds were run for this documentation-only setup.

## Current phase and iteration

Current development phase: unknown; not assigned from commit history. Current iteration: unknown; GitHub milestones could not be read. [Repository](https://github.com/nborzunov/media-crawler-app), [issues](https://github.com/nborzunov/media-crawler-app/issues), [milestones](https://github.com/nborzunov/media-crawler-app/milestones). Project board URL and exact milestone URL remain unavailable until authenticated inspection. Do not create replacements before checking existing resources.

## Where to resume

Next issue: unresolved because authenticated GitHub access is blocked. Inspect the refactor commit and the API README transaction caveat. After GitHub access is restored, reconcile the existing README roadmap with open issues before migrating any task; select one concrete issue and record its URL here.

Relevant files: `packages/api/README.md`, `packages/api/src/application/sources/refreshSource.ts`, `packages/api/src/infrastructure/`, `packages/web/src/`, `justfile`.

Unresolved questions: Which existing board/milestone is current, which issue should be Ready, and what is the owner-confirmed Active / Paused / Maintenance / Archived state?

## Important decisions

Keep domain rules in domain modules and UI state outside presentation components, as required by AGENTS.md. Shared Source / Post data and per-user UserPost state remain distinct. Preserve the glossary below. Repository issues hold task checklists; this file is a handoff. See [management conventions](docs/project-management.md).

## Local run and checks

Install with `pnpm install`. Start PostgreSQL with `docker compose up -d`, then `pnpm db:migrate` after it is ready. Run `pnpm api:dev` and `pnpm dev` separately. Checks: `pnpm check`, `pnpm build`, `pnpm --filter api test`, `pnpm --filter api exec tsc --noEmit`. See `justfile` for database readiness and migration recipes. Commands were read from repository files, not executed in this review.

## Deployment and infrastructure

No repository-to-Railway mapping was verified. The `kino` service exposes no configured source repository; its name is insufficient evidence. Do not record it as this app.

## Last reviewed

2026-11-18 — GitHub access rechecked: `gh api repos/nborzunov/media-crawler-app --jq .full_name` failed to connect to api.github.com. `gh auth status` reported the stored nborzunov token as invalid, but token validity cannot be independently established while API connectivity fails. No callable GitHub connector is available in this session. Next action: restore API connectivity, then recheck authentication and inspect existing issues, board, phase, and milestones; no Ready issue or board update could be verified. No application checks were run during this access check. Earlier local-file, Git-state, and Railway inspection remains as recorded above; browser sign-in was not rechecked.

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
