# Media Crawler

## Purpose

A reader for chosen RSS, YouTube, and Spotify Sources, supporting mindful consumption without recommendation feeds. See [PRODUCT.md](PRODUCT.md) for product context and [DESIGN.md](DESIGN.md) for the visual system.

## Reader flow integration handoff

- **Working branch** is `nborzunov/feat/reader-flow`. [Reader flow #37](https://github.com/nborzunov/media-crawler-app/issues/37) tracks owner review of the combined pull request into `main`. The integration branch contains the accepted [design #38](https://github.com/nborzunov/media-crawler-app/pull/43), [New posts and paged Post lists #39](https://github.com/nborzunov/media-crawler-app/pull/45), [keyboard shortcuts #40](https://github.com/nborzunov/media-crawler-app/pull/44), [Topics #41](https://github.com/nborzunov/media-crawler-app/pull/47), and [media progress #42](https://github.com/nborzunov/media-crawler-app/pull/46).
- **Verification** passed all five CI checks on each feature PR. The final Topics PR included the earlier features and passed 277 production browser cases with 19 intentional skips. Desktop and mobile views were inspected in both themes. See [the final feature CI run](https://github.com/nborzunov/media-crawler-app/actions/runs/46247207826) and each sub-issue for its reviewed range, screenshots, and limitations. The combined pull request runs a fresh comparison against `main`.
- **Owner review follow-up** for [PR #48](https://github.com/nborzunov/media-crawler-app/pull/48) fixed three reproduced findings. Post list actions wait for the pending query's results. Shortcut settings accept one save at a time. Restoring a Topic preserves explicit moves made after deleting it in the draft. All 264 web tests and 58 targeted browser cases passed, with 14 expected viewport/input skips. Typechecks, changed-file Svelte analysis, design and localization checks passed. New posts, Organize Subscriptions, and Shortcut settings with a fine pointer were inspected at desktop and narrow widths in both themes. See PR #48 for CI on the pushed fixes.
- **Dialogs keep their content while closing (2026-12-06, owner: critical)**: Organize Subscriptions flashed an empty tree, the Topic delete confirm a blank title (“Delete the Topic “”?”), and Delete account a cleared email field during the 180ms close animation, because closing cleared the state they read. The fix adds `keepWhileClosing` (`components/keep-while-closing.svelte.ts`) for dialogs whose `open` comes from data that closing clears, and makes Delete account clear its field on open. The browser probe `watchDialogClosing` (`tests/ui/closing.ts`) covers all three. The rule is in DESIGN.md → Dialogs and feedback and in AGENTS.md. Audit: the other modals show fixed copy (Settings confirms, the shortcut list), keep their props (Unsubscribe), or unmount without animating (Add subscription); menus and popovers close without an exit animation. Checks passed: 139 browser cases (topics, reader, notifications, unsubscribe, shortcuts) on desktop-light, desktop-dark and mobile-dark; 41 account/topic unit tests; typecheck; and the Svelte, design, localization and format checks.
- **Owner review round 2 (2026-12-05)** applies the owner's choices on `nborzunov/feat/reader-flow`. Variants were prototyped on local branch `nborzunov/prototype/reader-review-48` (not pushed). Post rows mark unread with an accent bar on the left edge (variant B). Subscription and Topic unread counts stay a plain accent number (variant A). Default keys follow Feedly/Inoreader (`Shift+J/K` Subscriptions, `s` Later, `v` original), and rare actions get no default key (`defaultBinding: null`). A "Then press" hint appears after a pause on `g`. Tooltip timing is app-wide in `tooltip-timing.ts` (400ms first, instant neighbours), recorded in DESIGN.md, `.cursor/rules/tooltips.mdc` and AGENTS.md, and guarded by `tests/ui/tooltips.spec.ts`. Detail moved into tooltips: Post date and marks, the Subscription site (one-line rows), the list count and the refresh time (Refresh is now a header icon). Wide screens use layout B: from 1440px (`wide:` breakpoint) the Post list sits beside the open Post, the Post is one centred column, and `tests/ui/layout.spec.ts` guards it. A duplicate mobile Back arrow was fixed. Checks passed: 267 web and 440 API unit tests; 182 browser cases on desktop-light, desktop-dark and mobile-dark; 98 @visual cases; typecheck; and the Svelte, design, localization and format checks. Both themes were inspected from 390 to 2560px. Pushed with `SKIP_PRE_PUSH=1` (linked worktree), so CI is the gate.
- **Open verification** includes real YouTube and Spotify playback, which was stubbed in browser contracts, and production migration timing. The shared migration `0011_reader_flow` rewrites `posts` under an exclusive lock. Topic touch drag was checked with Chromium touch emulation.
- **Next** is owner review of the combined pull request linked in #37. #37 and #41 have no assigned GitHub milestone. The GitHub credential lacks `read:project`, so the board's Ready status could not be verified or updated. The phase and management milestone below still apply.

## Digests and notifications handoff

- **Working branch** is `nborzunov/feat/digests-and-notifications`. [Epic #16](https://github.com/nborzunov/media-crawler-app/issues/16) holds the feature decisions and [#28](https://github.com/nborzunov/media-crawler-app/issues/28) holds integration evidence. Review the local database and session changes with #28 before publication. [Handoff #2](https://github.com/nborzunov/media-crawler-app/issues/2) was verified Ready on 2026-11-24. Web push is in [backlog #17](https://github.com/nborzunov/media-crawler-app/issues/17).
- **Database changes** batch Digest preview metadata, crawl Notifications and Email deliveries, unread counts, Digest scheduling, image registration and account erasure locks. Source feeds and collections use joined reads. Scoped updates enforce ownership, Notification writes preserve deduplication, and Subscription removal retains history. PostgreSQL session authentication uses one query on both the ID-only and full-user paths. The [API follow-ups](docs/api-query-follow-ups.md) also batch live Subscription audiences, join Digest detail and Subscription metadata, skip the erasure-only export lookup, and use one Notification feed refresh request. Manual refresh returns the Source state it already obtained.
- **Local verification** used disposable PostgreSQL and Docker. `pnpm verify:checks` passed 333 API, 77 web and 122 tooling tests on the session change. The two-instance Redis and API outage scenario passed with single-query sessions. Before the session change, the query optimizations also passed the production build, 115 browser cases with one intentional viewport skip, and all eight real-stack E2E scenarios. The [query tests](packages/api/src/application/queryEfficiency.postgres.test.ts) and [session route test](packages/api/src/api/session.postgres.test.ts) verify counts and access rules.
- **Follow-up verification** passed 377 API tests with PostgreSQL and Docker, plus focused checks for the final history cursor and overlapping refresh assertions. The isolated follow-up snapshot passed typechecks, 120 web tests, 122 tooling tests and the production build. Browser contracts passed 167 cases with five intentional viewport skips. Three real-stack browser scenarios passed for Notify delivery, cross-tab and cross-instance live updates, and Digest delivery and history. Notification feed captures were inspected on desktop and mobile in both themes. The shared worktree's typecheck encountered Settings errors from concurrent web changes.
- **Open verification** includes production query plans and latency, the Postgres backup schedule, deployment timezone and production email delivery. The timeline still parses publication dates in the API. Profile that scan on representative workloads before adding a date normalization migration. See [session history](docs/history/2026-11-24-project-handoff.md) for baseline measurements, prior feature checks and the earlier GitHub branch-protection limitation.
- **Production deployment (2026-11-26)** runs on Railway: project `media-crawler`, environment `production`, region EU West, public at https://web-production-f949fa7e.up.railway.app (no custom domain yet). [`.railway/railway.ts`](.railway/railway.ts) defines the services, and [docs/deployment.md](docs/deployment.md) lists them with their variables. Railway source metadata shows `api` and `web` built from `nborzunov/media-crawler-app` `main`, rebuilding after `Verify` passes ("Wait for CI"). `web` (Caddy) is the only public service; it proxies `/api` to two `api` replicas and `/media` to MinIO. Postgres, Redis (append-only, no-eviction) and MinIO (5 GB volume) are private. Variables live only in Railway. The first deploy (b42b70b, [PR #35](https://github.com/nborzunov/media-crawler-app/pull/35), remote CI green) was verified live: both replicas served `/api/health/ready` (`ready`, Redis `up`), the SPA fallback, `/media` and the event stream answered through `web`, and the API logged the real client IP. A sign-in code request was accepted (`{"ok":true}`) with no mail errors, but delivery was not confirmed. Without a verified domain, Resend delivers only to the Resend account owner. Backups on the Hobby plan are unconfigured.
- **Pre-push hook hazard (2026-11-26)**: run from a linked worktree, the pre-push gate's tooling tests inherited the hook's Git environment. They wrote fixture state into the shared repository: `core.bare=true`, a fixture user, `core.hooksPath=/dev/null`, fixture branches and an empty commit on the pushed branch. The repository was repaired. Until the tests isolate their Git environment, push from worktrees with `SKIP_PRE_PUSH=1` and rely on CI.
- **Modern Web Guidance** synchronized the reader theme with the document's native color scheme and replaced five API copy-and-sort or copy-and-reverse patterns. The two remaining findings preserve Firefox 114 support in the web error sorter and Redis JSON payload behavior in the in-memory event bus. The production build, 136 web tests, 30 focused API tests, and four Appearance browser cases passed. The Appearance captures were inspected on desktop and mobile in both themes. On 2026-11-24, after the Settings fixes (through 4b29201), `pnpm check` passed and full `pnpm verify` passed: 377 API, 141 web and 122 tooling tests, design and localization checks, the production build and 193 browser cases with five intentional viewport skips. All nine real-stack E2E scenarios passed.
- **Design alignment (2026-11-25)** brought the Unsubscribe menu onto the shared `menuClass`/`menuItemClass` (new `dangerMenuItemClass`, trash icon; its one-off shadow exception was removed from `design-policy.json`), set list dividers to `line` at 70%, moved icon buttons to the shared control timing and documented the item radius and border strengths in DESIGN.md. `pnpm design:check`, `pnpm check` and 94 browser cases (reader, notifications, cursor on `desktop-light` and `mobile-dark`; 2 intentional skips) passed; the menu was inspected on desktop and mobile in both themes. A matching Design System artifact was published separately (private, not linked from the repository). The cloud container's preinstalled Chromium differs from the pinned Playwright, so browser runs there need a local `executablePath` override.
- **List rows (2026-11-25)** were redesigned: Subscription and Post rows share the rounded row treatment without dividers; Post rows mark unread with an accent dot (no Read/Unread words on screen), keep muted Favorite/Later marks and drop the artwork lane when no Post in the list has artwork; Subscription rows show caught-up state in the title weight and put the Notify bell and a plain unread count in one trailing group; the options button appears on hover/focus with a mouse and always on touch. DESIGN.md records the rules. `pnpm design:check`, `pnpm check`, 31 reader unit tests and 80 browser cases (reader, digests, cursor, motion on `desktop-light` and `mobile-dark`) passed; rows were inspected at rest, on hover and with a menu open in both themes on desktop and mobile. The fixture has no Post artwork, so the artwork lane and its quiet fallback were not captured.

## Phase and iteration

Owner-confirmed portfolio state is **Active** (2026-11-18). Application phase and outcome iteration are unconfirmed. Management milestone [Make project switching reliable](https://github.com/nborzunov/media-crawler-app/milestone/1) has [iteration review #3](https://github.com/nborzunov/media-crawler-app/issues/3). The [project board](https://github.com/users/nborzunov/projects/10) tracks Status and Phase. Its automation verification is in [#5](https://github.com/nborzunov/media-crawler-app/issues/5).

## Decisions and boundaries

- Domain modules own business rules. Client workflows and preferences belong in state modules or containers. Shared Source and Post data is distinct from each user's state and collections.
- [ADR 0001](docs/adr/0001-retain-removed-domain-entities.md) defines retained entities and unfollowed-Source behavior. [ADR 0002](docs/adr/0002-erase-deleted-accounts.md) defines the physical-erasure exception. [Issue #15](https://github.com/nborzunov/media-crawler-app/issues/15) covers account export and deletion.
- Title search stays local to the current view. Sorting and filter preferences persist per browser and user. [Issue #8](https://github.com/nborzunov/media-crawler-app/issues/8) tracks the reader follow-up.
- The latest Subscription stretch defines Digest eligibility. Global Email masks saved choices. Email stays editable while Notify is off. Signed Email unsubscribe uses the rules recorded in [#16](https://github.com/nborzunov/media-crawler-app/issues/16).
- PostgreSQL keeps sessions and durable delivery state. Redis runs jobs, rate limits and live fan-out. Existing signed-in readers can keep reading during a Redis outage. Live clients fall back to polling, sign-in fails closed, and pending email is reconciled after recovery.

## Working in this repository

Follow the [development workflow](docs/agents/workflow.md), [coding standards](CODING_STANDARDS.md), [issue tracker](docs/agents/issue-tracker.md), and [design guardrails](docs/agents/design-guardrails.md) for UI changes. The workflow records setup and the verification commands. Use Node 24+ and a disposable PostgreSQL database for full verification. The [API README](packages/api/README.md) describes the test boundaries, crawl, and delivery paths.

Both the [older design session](docs/history/2026-11-19-design-session.md) and the [handoff history through 2026-11-24](docs/history/2026-11-24-project-handoff.md) preserve earlier decisions and evidence.

**Last reviewed** 2026-12-05.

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

**Topic**:
A user's own folder of Subscriptions. Topics nest to any depth; a Subscription is in at most one Topic, and Subscriptions without one stay at the root. A Topic's Post list holds the unread Posts of every Subscription under it. Deleting a Topic moves its contents up one level and never ends a Subscription.
_Avoid_: Folder, category, group, tag

**UserPost**:
A user's read state for a shared Post. Newly discovered Posts start unread for existing subscribers; refreshing a Source preserves existing read states.

**Favorite**:
A Post a user personally marks as a favorite, independently of its read state or continued Subscription to its Source. Represented by a heart.
_Avoid_: Bookmark, saved post

**Later**:
A personal collection of Posts intended for future consumption, independent of Favorites and read state. Posts remain until explicitly removed, including after unsubscribing from their Source; represented by a clock.
_Avoid_: Read later, queue, bookmark

**Notify**:
An on/off property of a Subscription, shown as a bell and off by default. When on, each new Post that starts unread creates a Notification; more than three in one crawl become one grouped Notification. Kept across unsubscribe and resubscribe. Its Email choice is saved even while the global Email channel is off.
_Avoid_: Alert, watch, follow

**Digest**:
A fixed list of Posts covering one daily or weekly period for a user, delivered in-app and optionally by email. It holds every Post discovered while subscribed since the previous Digest, read or unread; empty periods produce no Digest. Read, Favorite and Later show their current state.
_Avoid_: Newsletter, summary, roundup

**Notification**:
An in-app feed item: a Digest is ready, a new Post from a Notify Subscription, or several new Posts from one Source in one crawl. Kept forever; read by clicking it (or, for a single new Post, by opening the Post).
_Avoid_: Alert, message, push

**Sign-in challenge**:
A single-use email code with an expiry, resend cooldown, and failed-attempt limit.
