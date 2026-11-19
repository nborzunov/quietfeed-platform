# Session history — 2026-11-19

Historical handoff preserved before consolidation. Status and next actions below are historical; current state lives in root CONTEXT.md.

# Media Crawler

## Purpose and scope

A reader for shared RSS, YouTube, and Spotify sources, intended for mindful consumption without recommendation feeds.

## Current working state

Retrospective (2026-11-19): reviewed the current session and existing check wiring without implementing recommendations. Confirmed `design-check.mjs` misses named colors in background/border shorthands; formatting and changed-Svelte analysis remain outside CI. Recommended next local action: harden those checks, then consolidate fixture-backed visual review and shorten this handoff. Existing test results, GitHub protection limitation, phase uncertainty, milestone links, and Ready issue remain recorded below.

Owner-confirmed portfolio state: **Active** (2026-11-18). The architecture refactor is merged in [PR #1](https://github.com/nborzunov/media-crawler-app/pull/1). Management documentation was merged in [PR #4](https://github.com/nborzunov/media-crawler-app/pull/4).

Reader organization and refresh controls for [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6) are implemented on `feat/reader-organization-refresh` and awaiting review in [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7). The owner confirmed the consolidated scope and test seams. The implementation was moved off local main before publication; local main matches origin/main. Verified: 59 API tests including PostgreSQL concurrency/persistence, 11 web tests, both typechecks, and production build under Node 24. Desktop/mobile visual checks used isolated fixture data; no deployment or production-timezone verification was performed. Standards and Spec reviews have no outstanding findings.

UI review follow-up (2026-11-19): refined the existing reader with shared header search/filter/sort controls, styled filter switches, compact Kind tabs, contextual Post options, filled Favorite/Later states, and relative refresh status with formatted timestamps. Favorites and Later follow Subscriptions in navigation. Verified 11 web tests, zero Svelte/typecheck errors or warnings, and the production build under Node 24; desktop and 390px mobile fixture checks covered both themes, filtering, sorting, empty search, read actions, and Later removal/re-addition. No API changes or API test rerun. The Svelte autofixer still flags the existing sanitized article `{@html}` rendering; its DOMPurify boundary was inspected. Temporary QA servers/config/data were removed. [Handoff review #2](https://github.com/nborzunov/media-crawler-app/issues/2) was verified Ready on the board. The UI follow-up has not had a separate code-review skill pass.

Retrospective follow-up (2026-11-19): added full `pnpm verify` CI with required PostgreSQL coverage, automatic web-test discovery, a locally installed protected-branch commit hook, pinned changed-file formatting/Svelte tools, and Playwright reader fixtures/contracts with desktop/mobile light/dark screenshots. `DESIGN.md`, `CODING_STANDARDS.md`, and `docs/agents/` now define visual review, reviewer sources, branch/worktree checks, and issue reconciliation. The personal implement skill was also updated to create a feature branch when needed and hand off a reviewed commit range. Workspace setup/runtime pinning were explicitly excluded. Verified locally: `pnpm verify` passed both typechecks, 59 API tests with no PostgreSQL skip, 11 web tests, three Git-hook installation/preservation tests, production build, and 20 browser tests. Representative screenshots were inspected. The missing-database verification path correctly failed. GitHub [CI passed for `bb5f422`](https://github.com/nborzunov/media-crawler-app/actions/runs/44500390350), including browser-tooling typechecking and all three hook tests. Standards and Spec review of `956da13...bb5f422` have no remaining findings; branch-switch/worktree and existing-hook preservation findings were fixed. The installed hook lives in shared Git metadata so it survives branch switches. User changes in `.gemini/settings.json` and `.github/hooks/` were preserved and excluded. Issue #6 now records confirmation, implemented criteria, PR/evidence, and the outstanding deployment-timezone check.

Impeccable initialization (2026-11-19): added repository-wide `PRODUCT.md` after owner confirmation that the audience includes both the owner and a broader audience. Recorded code-first in `.impeccable/config.json` and prepared the web app live configuration after CSP detection returned no policy signals. No UI or runtime behavior changed; live mode has not been launched or verified. Product audience details, pricing, and product-specific accessibility requirements remain undecided. Issue #6 was read and handoff #2 was verified Ready; existing phase/milestone uncertainty and next PR review action remain unchanged.

Impeccable hooks (2026-11-19): enabled the project design detector with the official `hooks on` command and recorded local consent. Status confirms enabled, no ignores or environment override, and existing wiring for Claude, Agents, Cursor, GitHub, Gemini, and Agent; Grok is not wired. Harness reload/trust requirements still apply; automatic execution was not tested. Next action and phase/milestone links remain unchanged below.

Impeccable source scan (2026-11-19): `impeccable detect packages/web/src` scanned 38 files using regex only and returned one `side-tab` finding at `packages/web/src/routes/layout.css:151` (`border-left: 3px solid var(--color-accent)`). No UI changes or ignores were made. Parsed-page contrast, tiny-text, and other element checks did not run; a running-page detector scan is the next action for fuller detector coverage. The existing PR review action and management links remain below.

Impeccable critique and audit (2026-11-19): user authorized two independent assessments of `packages/web`. Critique scored 27/40; audit scored 17/20. Reports: `.impeccable/critique/2026-11-19T10-23-31Z__packages-web.md` and `.impeccable/audit/2026-11-19T10-23-31Z__packages-web.md`. Priorities: expose Post metadata to assistive technology, improve mobile collection metadata wrapping, explain subscription/retention consequences, label desktop collection navigation, and distinguish populated welcome from empty library. Audit additionally found no Change email recovery in code sign-in, stripped article image optimization attributes, and weak prose link affordance. The detector side-tab finding is a conventional blockquote, not a verified defect; rendered dark-glow attribution remains inconclusive. No UI changes or ignores were made. Verified this run: `pnpm check` passed (zero Svelte errors/warnings), four screenshot projects passed and all 20 reader theme/viewport/view captures inspected; isolated native browser verified row accessibility omission and initial Add dialog. No physical-device, screen-reader audio, text-zoom, production performance, real authentication delivery, or end-to-end subscription verification. All owned QA servers/tabs stopped, temporary proxy removed. Handoff #2 verified Ready. Next local action: owner selects findings/scope for fixes; existing PR #7 review, unconfirmed application phase, and management milestone links remain below.

Reader polish (2026-11-19): implemented the user-authorized confirmed critique/audit fixes while preserving `DESIGN.md`: accessible Post context through descriptions; separate mobile collection Source line and intact dates; subscription/read-history/collection-retention guidance; desktop Favorites/Later tooltips; quiet populated-library selection cue; Change email in sign-in state; Post-load Retry through reader state; safe article image loading/decoding and intrinsic dimensions; underlined prose links; Kind wording consistency. Source menus also name the Source in unsubscribe confirmation. Existing menu-based Post actions and personal collection semantics are preserved.

Verified: 12 web tests under Node 24; API/web/browser-tooling typechecks; changed-Svelte autofixer with no diagnostics; changed-file formatting and diff whitespace checks; production build with isolated fixture DATABASE_URL. The initial 36-case browser suite and subsequent targeted runs establish all 40 distinct current browser cases across desktop/mobile and light/dark. New coverage checks accessible descriptions, retry recovery, email correction, sanitizer safety/image geometry, prose underlines, and keyboard tooltips/dialog cancellation. All 20 reader captures and Add/unsubscribe/code-sign-in/error states were visually reviewed; test screenshots are ignored under `test-results/`. An early tooltip test assumed an ARIA role the installed Bits UI does not render; corrected to its content attribute. A prose-style check now waits for hydrated article content. Both corrected tests pass. Build initially lacked DATABASE_URL and unit tests initially used shell Node 20; reruns with the documented runtime/fixture configuration passed.

Explicit sanitizer-boundary review: tag restrictions, event/script removal, HTTPS-only images and safe external-link attributes are retained. Only positive bounded intrinsic dimensions are admitted; lazy loading/async decoding are assigned after sanitization. Browser regressions exercise unsafe images, script/event removal, and invalid dimensions. No API/domain changes, API test rerun, PostgreSQL/full `pnpm verify`, real email delivery, physical-device or screen-reader-audio verification. No independent code-review pass or deployment. All test-managed servers stopped. The critique helper invalidated/closed the directory-target snapshot during `latest`; the historical score is not a new post-fix assessment. Audit/critique history remains available.

Next local action: review the polish diff and optionally rerun critique/audit on the fixed interface; owner review of PR #7 remains the broader project action. Handoff #2 was reverified Ready. Application phase/iteration remain unconfirmed; current management milestone and review links below are unchanged. Last reviewed: 2026-11-19.

Design-system documentation (2026-11-19): merged current implemented tokens, variants, interaction states, and responsive rules into `DESIGN.md`, retaining the established quiet reader direction, palette, font, icon family, navigation order, list/menu principles, state boundaries, and original review guidance. Added machine-readable frontmatter and `.impeccable/design.json` schema v2 with eight isolated component previews and supporting elevation/motion/breakpoint metadata. No application code changed in this documentation pass. Used incumbent “quiet workspace” language rather than inventing a new creative direction. Dark token entries document overrides; components continue using shared semantic CSS variables. No unimplemented tonal ramps were added.

Verified documentation parsing, all current light/dark color values, token reference resolution, sidecar JSON/schema version, and formatting/whitespace. Rendered all eight previews in both themes with the actual Source Sans 3 font and inspected both captures; temporary browser contexts were closed. Runtime application checks from the polish pass remain the latest; this pass did not rerun them. Existing polish changes remain uncommitted. Next local action: extract proven repeated patterns into the existing shared design-system implementation, or review the accumulated diff; broader PR #7 owner review and application phase/iteration uncertainty remain unchanged. Handoff #2 remains the recently verified Ready issue; current management milestone links are below. Last reviewed: 2026-11-19.

Shared UI extraction (2026-11-19): consolidated seven repeated primary-button icon wells into presentation-only `button-icon.svelte`, seven tooltip portal/content bodies into `tooltip-content.svelte`, and three introduction feature-row style copies into `introFeatureClass` in the existing shared styles module. Migrated every matching caller. Repeated control transitions now use `--ease-control` and `--duration-control` in `layout.css`; modal opening shares the easing while retaining its duration. Kept the existing distinct Post-detail icon treatments and dialog/saved-state patterns local. Updated `DESIGN.md` with usage examples and `.impeccable/design.json` motion metadata/previews. All existing product and visual decisions remain intact; no domain/API/state behavior changed in this extraction.

Verified this pass: 12 web tests under Node 24; all 40 browser cases in one complete run across desktop/mobile and light/dark; API/web/browser-tooling typechecks; changed-Svelte autofixer (existing sanitized HTML boundary noted, no new diagnostics); production build using the fixture DATABASE_URL; formatting and whitespace checks. All 20 reader screenshots were pixel-identical to the pre-extraction captures. Also inspected eight fresh public landing/sign-in captures across both sizes/themes, checked landing overflow, and measured normal control duration/easing plus reduced-motion override in Chromium. An initial temporary browser interception matched an auth source-module path; narrowed it to API pathnames and the rerun passed. Screenshot evidence remains ignored in `test-results/`. All owned browser contexts and the temporary Vite server were stopped. No production/physical-device/screen-reader-audio, PostgreSQL/full pnpm verify, or independent code-review rerun; no API code changed. Temporary baseline/comparison files removed.

Next local action: review the accumulated polish/documentation/extraction diff, then implement enforceable design-system guardrails if requested. Owner review of PR #7 remains the broader action. Handoff #2 was reverified Ready. Application phase/iteration uncertainty and current management milestone/review links remain below. Last reviewed: 2026-11-19.

Design guardrails (2026-11-19): added frontend instructions in `AGENTS.md` and a scoped Cursor rule pointing to `docs/agents/design-guardrails.md`, plus reviewer/PR-template prompts for component/token reuse, new-variant justification, and rendered evidence. Added `scripts/design-check.mjs` and seven behavioral regression tests. The checker parses Svelte/CSS and TypeScript literal forms, rejects known copied primitives, new arbitrary utilities/raw palette usage, and palette tokens absent from DESIGN.md. `design-policy.json` preserves 97 exact incumbent file/value exceptions; exceptions require a reason and review, and there is no automatic baseline-update command. This is bounded enforcement, not proof against every computed class/alias or semantic misuse.

Pinned repository `impeccable@4.10.0` and native engine 0.1.27 through the lockfile, independent of the personal skill launcher. pnpm added exact-version release-age exceptions for those packages. Added `design:check` / `design:detect`, included both in `pnpm verify`, and added the dedicated `Design guardrails` CI job. Existing PostgreSQL/browser verification and screenshot upload remain unchanged. Persisted the supported file-scoped side-tab exception for `layout.css` because DESIGN.md explicitly retains the conventional article blockquote treatment; it is broader than a selector exemption, so new changes there still require review. No new UI changes in this guardrail pass.

Verified: both design commands pass (detector has four advisory notices, no primary findings); a temporary invalid fixture made the static CLI exit 1 and detector exit 2, then was removed. Seven design tests and all three existing hook tests pass. `pnpm test` under Node 24 passes 58 API tests with one PostgreSQL skip, 12 web tests and 10 tooling tests. Both package/browser-tooling typechecks, frozen-lockfile install, workflow/rule YAML parsing, formatting and whitespace checks pass. Independent engine probe with personal engine override unset and a fresh cache path succeeds. Full PostgreSQL `pnpm verify`, remote CI, and browser/build reruns were not performed in this pass; the extraction's 40-case browser run/build and screenshot parity remain the latest application verification.

Merge enforcement limitation: GitHub API returned HTTP 403 for main protection on this private repository: a plan upgrade or public visibility is required. Visibility/protection were not changed. After feature availability is restored, require `verify` and `Design guardrails` while preserving existing protections. Local CI changes remain uncommitted/unpublished; no new GitHub CI run is claimed. Next local action: review/publish the accumulated changes through a feature PR, observe its CI, then enable required checks when the plan supports them. Handoff #2 was reverified Ready. Existing application phase/iteration uncertainty and management milestone/review links below remain unchanged. Last reviewed: 2026-11-19.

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

Issue #6 passed 59 API tests, including PostgreSQL attempt persistence and concurrent refresh checks, 11 UI state tests, both typechecks, and the web production build under Node 24. Desktop and mobile visual checks used isolated fixture data. These checks were rerun by the retrospective verification workflow; see the linked CI evidence above. Live PostgreSQL rollback remains unverified; the integration coverage establishes attempt persistence and coalescing rather than general rollback behavior.

CI now runs the full verification command with PostgreSQL required. The protected-branch pre-commit hook is installed locally and installed by the root prepare script when it can preserve existing hook configuration. Typechecks cover both packages and web tests are discovered automatically. Server-side branch protection is not configured; visual design still requires human/reviewer judgement.

## Local run and checks

Install with `pnpm install`. Start PostgreSQL with `docker compose up -d`, then `pnpm db:migrate` after it is ready. Run `pnpm api:dev` and `pnpm dev` separately.

Checks and tooling: `docs/agents/workflow.md`. `pnpm check` covers both packages; `pnpm verify` additionally requires a disposable TEST_DATABASE_URL and runs all tests/build/browser checks. See `justfile` for database readiness and migration recipes.

## Deployment and infrastructure

No repository-to-Railway mapping is verified.

## Last reviewed

2026-11-19 — Implemented the agreed retrospective guardrails, excluding workspace setup/runtime pinning. Full local verification and GitHub CI for code commit `bb5f422` passed. Standards/Spec review covers `956da13...bb5f422`; subsequent changes only reconcile this handoff. Next action remains owner review of PR #7. Phase/iteration limitations and management links remain above.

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
