# Project handoff history through 2026-11-24

Working notes retained from the handoff before it was condensed. The [current handoff](../../CONTEXT.md) records the next action and most recent verification.

## Purpose and scope

A reader for chosen RSS, YouTube, and Spotify Sources, supporting mindful consumption without recommendation feeds. PRODUCT.md holds product context; DESIGN.md holds the implemented visual system.

## Session lookup — 2026-11-24

Feed, Settings, Notifications, Digests and live events authenticate with one PostgreSQL lookup of the hashed session token and its expiry. PostgreSQL's Session foreign key ensures the user exists. The existing route guards still scope requests to the authenticated user. Account, `/auth/me` and queue administration read the User through a single join. Sign-out still removes the session and account erasure removes all of the user's sessions in its transaction.

The [PostgreSQL-backed route test](../../packages/api/src/api/session.postgres.test.ts) verifies statement counts, 401 for missing, tampered, expired and revoked sessions, and 403 for cross-user reads and writes. `pnpm verify:checks` passed all 333 API, 77 web and 122 tooling tests. The two-instance outage E2E passed, including signed-in reading while Redis was down and recovery after restart. Production latency remains unmeasured. Next action is local review with the database changes covered by the [#28](https://github.com/nborzunov/media-crawler-app/issues/28) verification history. [Handoff #2](https://github.com/nborzunov/media-crawler-app/issues/2) remains Ready on the board.

## Database query audit — 2026-11-24

Reviewed query paths at `3f26456` on `nborzunov/feat/digests-and-notifications`. A disposable PostgreSQL 18 database with the current migrations and Drizzle repositories confirmed 3, 11 and 41 SQL statements for Digest-only Notification pages of 1, 5 and 20 entries. Marking an unread Notification took four statements. Opening a Post with no matching Notification took two statements in the Notification helper. Counts exclude session middleware and setup. Production workload and latency remain unmeasured.

The local implementation on `nborzunov/feat/digests-and-notifications` batches Digest preview metadata, crawl Notification and Email delivery writes, unread counts, Digest scheduling reads, image registration and account erasure locks. Scoped atomic writes handle UserPost toggles, Notification reads and Subscription removal. Subscription setup seeds existing Posts directly in PostgreSQL. Settings writes update only the fields supplied. Source feeds and collections load their rows with joins, the timeline calculates publication statistics in one pass, and refresh checks only incoming Post IDs against storage. The existing schema and HTTP contracts support these changes.

The [PostgreSQL regression tests](../../packages/api/src/application/queryEfficiency.postgres.test.ts) verified two statements per sampled Digest Notification page, two to mark an unread Notification read, one to toggle a UserPost and one base query each for a Source feed and a collection. They also cover missing ownership, concurrent toggles and read marks, stable paging, and delivery retries. A real-stack run exposed a nullable join mapping that hid unmarked Posts. The fix passed the reproduced PostgreSQL regression, all 332 API tests and all eight two-instance E2E scenarios, including Redis and API instance loss, polling fallback and delivery reconciliation. Earlier `pnpm verify` passed 77 web tests, 122 tooling tests, the production build and 115 browser cases with one intentional viewport skip. Synthetic query plans used the existing indexes for Source feed and latest-Digest lookups. Production query plans and latency remain unmeasured.

Next action is local review of the database changes on this feature branch alongside the existing [#28](https://github.com/nborzunov/media-crawler-app/issues/28) verification. [Handoff #2](https://github.com/nborzunov/media-crawler-app/issues/2) remains Ready, verified on the project board on 2026-11-24.

## Test suite cleanup — 2026-11-24

Local follow-up on `nborzunov/feat/digests-and-notifications`, based on `3f26456`. API validation now uses the real Fastify routes. Notification feed paging and recovery are checked through the store, and localization hook behavior through the installed hook and real checker. The regular browser suite exercises light desktop and dark mobile, with `@visual` cases in all four viewport/theme combinations. `UI_TEST_PORT` allows concurrent worktrees to use separate browser test ports. The two-instance test waits for sign-in mail to arrive before verifying the code.

Local static checks, typechecks, 327 API tests (including PostgreSQL and Docker), 77 web tests, 122 tooling tests, and the production build passed. The browser stage was run separately after another worktree released the default port. It passed 115 cases with one desktop skip for a mobile-only scenario. Scheduled browser cases fell from 200 to 116, with local runs of about 120 seconds before and 32 seconds after under different background load. The visual review passed all 40 cases on an alternate port. Targeted real-stack E2E passed for cross-tab updates and Digest delivery and history. The remaining six E2E cases and remote CI were outside this verification run.

The route test follow-up gives Settings, Notifications and Digests a shared Fastify fixture with automatic cleanup. Tests verify saved state through later requests and observe unread changes through the event bus. The domain suite covers the three-to-four Post burst boundary, and the PostgreSQL suite verifies Notify survives resubscription. The [API test boundaries](../../packages/api/README.md#test-boundaries) record where to put new cases. `pnpm verify:checks` passed with 327 API, 77 web and 122 tooling tests and zero skips. All 39 focused tests passed after the final assertion edits. Browser and remote CI results are from the earlier run recorded above or the issue history.

The next pass extends the route fixture to Auth, Account, Unsubscribe and Feed. Unsubscribe checks saved choices through Settings, the Account throttle test distinguishes two sessions on the same IP, and Feed image checks follow URLs returned by the API to stored images. The PostgreSQL account and schema suites now share one migrated connection pool per file and still seed fresh rows per test. Their 17 tests took 2.06 seconds before and 1.30 seconds after in local runs against fresh disposable databases. The isolated migration upgrade test also passed. `pnpm verify:checks` passed again with 526 tests and zero skips. The 17 PostgreSQL cases also skipped cleanly when run without a test database URL.

Next action is local review of the test changes on the feature branch. Issues [#15](https://github.com/nborzunov/media-crawler-app/issues/15), [#20](https://github.com/nborzunov/media-crawler-app/issues/20) and [#28](https://github.com/nborzunov/media-crawler-app/issues/28) hold the relevant feature verification history. [Handoff #2](https://github.com/nborzunov/media-crawler-app/issues/2) remains Ready, verified on the board on 2026-11-24.

## Digests and notifications — 2026-11-24

[Epic #16](https://github.com/nborzunov/media-crawler-app/issues/16) holds the owner decisions of 2026-11-23; sub-issues #18–#28 carry the parts. Work is integrated on `nborzunov/feat/digests-and-notifications`; #28 (live wiring, end-to-end verification and docs) closes it on `feat/dn-d1`.

- **Capabilities:** Notify per Subscription (bell, off by default), new-Post and grouped (more than three per crawl) Notifications with email, scheduled daily/weekly Digests with a page and history, an in-app Notification feed (desktop bell popover, mobile `/notifications` page reachable from the Subscriptions header and the More menu), Settings → Notifications (Channels, Digest, Subscriptions) with global Email masking, signed unsubscribe links (page and one-click), unread badges, and a permanent image archive.
- **Infrastructure:** two or more API instances behind a proxy; Redis (AOF) for BullMQ schedulers (crawl, digest tick, delivery reconciler: each once across instances), queues (email, images) with retries and dead-letter, the rate-limit store and pub/sub fan-out to SSE (`GET /events`). Redis down: reading works, sign-in fails closed, clients poll, jobs resume and pending emails are reconciled. The web client calls the API under `/api`.
- **Live reader (#28):** `lib/reader/live.ts` keeps an overlay of pushed unread counts, refresh status (anyone's refresh), new Post ids (the "N new Posts" bar; never inserted into the list) and read/Favorite/Later changes; the polling fallback fills the same overlay from REST. The API publishes `userPost.changed` on every read/Favorite/Later change, `unread.changed` (posts) on read changes and after crawls, and `source.refreshState` when a refresh starts and after it commits. Opening a Post reads its loaded single-Post Notification.
- **Decisions recorded in #16 and its parts:** Digest "discovered while subscribed" uses the latest subscription stretch only; Digests arrive about two minutes after their time (settle delay) and one Digest covers an outage; Digest history is linked from the Notification feed footer and Settings (the Subscriptions-column link was dropped as a duplicate); Email stays editable while Notify is off; "Stop emails" is not a dangerous action.
- **Dev/test escape hatches:** `DEV_TRUSTED_FEED_HOSTS` and `MAIL_SINK_DIR`, both ignored in production. `pnpm test:e2e` runs the browser scenarios and the Redis/instance failure run against the real stack (see workflow.md); it is not part of `pnpm verify`.

Remaining limitations are listed in the #28 final report. Web push stays in backlog #17.

## Account export and deletion — 2026-11-23

[Issue #15](https://github.com/nborzunov/media-crawler-app/issues/15) holds the owner-confirmed scope from a design session. Work is on branch `nborzunov/feat/export-delete-data`, started from `0b13842`.

- **Data tab:** downloads active Subscriptions as OPML and all account data as versioned JSON.
- **Account tab:** shows the email read-only. Delete… opens a dialog that requires the email to be typed.
- **Erasure:** an immediate hard delete in one transaction. It removes the user, sessions, sign-in codes, all Subscriptions and UserPosts, plus Sources that only this user ever followed and their Posts. A deletion notice is emailed after commit; it never undoes the deletion. [ADR 0002](../../docs/adr/0002-erase-deleted-accounts.md) records this exception to ADR 0001.
- **Shared inventory:** export and erasure share one user data inventory. Guard tests fail when a schema table is unclassified, when a user-linked table is not erased, or when an inventory table lacks seed fixtures. PostgreSQL tests check every section generically for two-user isolation, erasure, rollback, and re-registration.
- **Shared dialog shell:** Unsubscribe and Delete account now share `ConfirmDialog`. The Unsubscribe title is a single catalog message.
- **Settings layout (owner follow-up):** all tabs use described `SettingsRow` lists with explicitly named actions instead of a form grid.
- **Dangerous Action Rule (owner request):** destructive actions are confirmed in `ConfirmDialog` and styled with new `danger`/`on-danger` tokens and `dangerButtonClass`. Recorded in DESIGN.md, AGENTS.md, CODING_STANDARDS.md, `.cursor/rules/dangerous-actions.mdc` and `.kiro/steering/dangerous-actions.md`. An app scan found two dangerous actions, Unsubscribe and Delete account; both comply.
- **Review fixes:** an independent Standards and Spec review led to these changes:
  - Erasure now takes the per-Source refresh advisory lock and row locks, and a scheduled refresh no longer re-creates an erased Source. A PostgreSQL test covers the lock wait.
  - A fixture covers a Source shared only through another user's removed subscription.
  - The guard now catches email and user-id columns that have no foreign key.
  - The account routes reuse the auth constants, and OPML serialization moved to the API layer.
  - Export errors use the shared API error policy.
  - After deletion the client goes to Sign in.
  - Settings defines its tab style once.

Local verification is recorded in issue #15. Unverified: remote CI, the Railway deployment mapping and its backup schedule, and real delivery of the deletion notice through Resend. Next action: owner review of the local feature work; publish only if requested.

## Localization guard — 2026-11-23

[Issue #11](https://github.com/nborzunov/media-crawler-app/issues/11) tracks the owner-requested subagent migration review and localization enforcement. Work starts from clean `9322e35` on `feat/localization`. Independent review found and fixed the missed document title, toolbar phrases assembled from fragments/internal identifiers, generated catalog key names and unused entries. English wording and component geometry are preserved.

The new `pnpm localization:check` parses supported frontend display sinks and follows local aliases, helper returns/imports and common expressions. Its staged mode scans the full Git index, including policy, and cannot be masked by unstaged source fixes. The active shared pre-commit hook chains the branch guard and scanner. The installer repairs stale paths while preserving custom hooks and migrates only recognized broken generated checkout hooks. CI adds Localization guardrails; `pnpm verify` includes the full scan. Read [the localization policy](../../docs/agents/localization.md) for exact coverage and dynamic-analysis limits. No exemptions are required by current source.

Final verification passes: 93 scanner regressions, seven real-hook integration cases, and the full test run (58 API, 16 web, 118 tooling; one PostgreSQL integration skip). Full-source scan reports zero violations. Typecheck has zero warnings/errors; changed Svelte analysis, formatting, static design policy and production build with fixture DATABASE_URL pass. The detector has no primary findings and two existing advisory notes. Subagent Standards/Spec review findings were resolved and rechecked, including script-scope shadowing, local dataflow and hook-deletion bypasses. Browser run passed 71/76 with five element-appearance timeouts under concurrent load; all ten affected desktop light/dark cases then passed with one worker. Artifacts remain in `test-results/interaction/` and `test-results/localization-guard-retry/`; representative desktop/mobile captures were inspected. PostgreSQL integration and remote CI remain unverified. Existing application phase/milestone links below are preserved; issue #2 remains Ready, verified on the board 2026-11-23. Next action: owner review of the local feature work; publish only if requested. Final commit and reviewed range are recorded in issue #11.

## Settings refinement — 2026-11-23

Owner follow-up: add System theme, remove sidebar theme controls, put Settings and Sign out in the avatar dropdown, and remove explanatory Settings copy. Implemented on the same `feat/localization` branch from `0cc6314`; English remains the only language. System removes the stored override, follows live OS theme changes and survives reload. Desktop avatar and mobile avatar/More open the account menu. Settings now uses a compact heading/Back control and simple labeled fields.

Twelve targeted reader/menu/settings browser checks pass across desktop/mobile light/dark, including logout, explicit theme persistence and live System theme changes. Screenshots in `test-results/settings-refinement/` were inspected. Typecheck passes without warnings; formatting, Svelte analysis, static policy and 95 unit/tooling tests pass, with one PostgreSQL skip. Detector has no primary findings and two existing advisories. All 76 browser cases pass; production build passes with a fixture DATABASE_URL. Direct Standards and Spec review found no issues; independent review could not complete because both reviewer agents hit a service usage limit. Earlier independent review evidence applies only to the original localization commit. Issue #10 records the accepted follow-up and verification. Next action: owner review of the local refinement; publish only if requested. Issue #2 remains Ready, verified 2026-11-23. Local web/API servers remain available at http://127.0.0.1:5173 and http://localhost:3000; readiness succeeded against the existing local database. No migration or infrastructure change was needed.

## Localization and settings — 2026-11-20

Branch `feat/localization` started clean at `d88b68d3b7c6dba3a8ae8f799c8138a20cede7f5`. [Issue #10](https://github.com/nborzunov/media-crawler-app/issues/10) records the owner-confirmed English localization and tabbed Settings scope. English interface messages now live in `packages/web/src/lib/i18n/en.ts`, including count/time formatting and accessible labels. Settings has General (English only) and Appearance (persisted light/dark), reachable from desktop Settings and mobile More. Existing theme controls remain synchronized.

Local verification: `pnpm check` passes without warnings; changed-file formatting/Svelte analysis and static design policy pass. Full unit/tooling run passed 58 API, 16 web and 21 tooling tests, with one PostgreSQL integration skip (no TEST_DATABASE_URL). Production build passed using a fixture DATABASE_URL. Design detector has zero primary findings and two existing advisory notices. The full browser run passed 74/76; its two desktop failures identified a punctuation collision in the Saved for Later accessible label. That was corrected, and all eight affected reader/settings cases then passed across desktop/mobile light/dark. General/Appearance screenshots and surrounding reader captures were inspected; captures are under `test-results/interaction/` and `test-results/localization-settings/` (four final settings cases passed, including selected-tab styling). Manual Orca inspection confirmed tab selection styles and immediate theme changes. Independent Standards and Spec review findings were fixed; the final committed range is to be recorded in issue #10. Next action: publish/review the local feature commit if requested; #2 remains Ready (verified on the board). Physical devices, screen-reader audio, remote CI and PostgreSQL integration remain unverified. No deployment or PR publication requested. The API is unavailable in the manual browser session, so fixture browser checks provide authenticated navigation coverage. Other registered worktrees have stale Git metadata paths; their status commands fail and no reconciliation was attempted. Existing working state and phase/milestone links below are preserved.

## Current working state

Owner-confirmed portfolio state: **Active** (2026-11-18). [PR #7](https://github.com/nborzunov/media-crawler-app/pull/7) merged into main on 2026-11-19; this was verified through GitHub during the retrospective. Earlier architecture/management work is in [PR #1](https://github.com/nborzunov/media-crawler-app/pull/1) and [PR #4](https://github.com/nborzunov/media-crawler-app/pull/4).

Local branch `nborzunov/design-improvements` contains reader/sign-in polish, product/design documentation, shared control extraction, frontend guardrails and environment setup. The latest reader follow-up is tracked in [issue #8](https://github.com/nborzunov/media-crawler-app/issues/8): explicit directional sort choices, Kind icons in tabs/rows, a compact Post header/actions, stable compact navigation references with legacy-link support, a URL → preview → save subscription wizard, and contextual illustrated empty states. The latest owner refinements replace the reverse toggle with a single sort menu, introduce distinct Subscriptions/Posts/Favorites/Later/search artwork, show only one empty state for genuinely empty libraries, and use a four-item mobile bar with account actions in More. Post controls sit to the right of the title, with overflow in narrow article panes. The owner restored Resend beside Change email below sign-in submission.

Environment setup is active locally through the shared Git post-checkout hook and install prepare. This workspace’s API/web files were copied from the main checkout and verified ignored with owner-only permissions. Personal Impeccable reporting references were updated outside the repository. Publication and remote CI evidence are tracked on the PR linked from issue #8. No deployment or independent code-review pass has been performed for this local series.

## Next action

Review the feature PR linked from issue #8 and its CI, then resolve any review findings before merging. Acceptance criteria belong in repository issues. Do not resume the obsolete PR #7 review task: it is merged. [Issue #8](https://github.com/nborzunov/media-crawler-app/issues/8) tracks the current reader follow-up; closed [issue #6](https://github.com/nborzunov/media-crawler-app/issues/6) remains the earlier behavior specification. Its deployment-timezone limitation is still unresolved. [Handoff #2](https://github.com/nborzunov/media-crawler-app/issues/2) remains the unblocked Ready task, last verified 2026-11-19.

## Current phase and iteration

Application phase and outcome iteration: unconfirmed. Management milestone: [Make project switching reliable](https://github.com/nborzunov/media-crawler-app/milestone/1), with [iteration review #3](https://github.com/nborzunov/media-crawler-app/issues/3). [Project board](https://github.com/users/nborzunov/projects/10) uses Backlog, Ready, In progress, Blocked, Done and Phase. Auto-add and closed-to-Done were verified in [issue #5](https://github.com/nborzunov/media-crawler-app/issues/5).

## Decisions and boundaries

- Domain modules own business rules; client workflows/preferences belong in state modules or containers, separate from presentation. Shared Source/Post data is distinct from per-user UserPost and collections.
- First subscriptions start existing Posts read. Resubscription preserves prior read state; Posts discovered while unsubscribed start read. Favorites/Later survive unsubscribe and remain independent of read state.
- Title search is scoped to the current view; sorting/filter preferences persist per browser/user, while search stays local to the view.
- Retained entities and unfollowed-Source behavior: [ADR 0001](../../docs/adr/0001-retain-removed-domain-entities.md). Account deletion is the exception and physically erases the account: [ADR 0002](../../docs/adr/0002-erase-deleted-accounts.md). Use its established vocabulary and DESIGN.md's components/tokens.
- Environment-file setup is now explicitly requested: missing files copy from the main checkout, falling back to local examples, through the shared post-checkout hook and install prepare. Runtime pinning and database provisioning remain excluded. Preflight reports prerequisites without installing a runtime or provisioning a database.

## Verification and limitations

Latest completed application verification before this retrospective: 12 web tests, all 40 browser cases, typechecks/Svelte analysis, production build with fixture DATABASE_URL, and 20 reader screenshots identical before/after extraction. Guardrails then passed 58 API tests with one PostgreSQL skip and 10 tooling tests; malformed fixtures proved static exit 1 and detector exit 2. Historical full PostgreSQL/CI evidence and reviewed commit ranges are in the [session history](../../docs/history/2026-11-19-design-session.md).

Retrospective verification passed: 58 API tests with one PostgreSQL skip, 12 web tests, 17 tooling tests, 44 browser cases, typechecks, formatting/Svelte analysis, detector/static policy, frozen install, and production build. The isolated visual review passed 16 cases and retained all 48 indexed captures after the later interaction run. New mobile public/sign-in captures were inspected. Regression tests prove committed formatting/Svelte defects fail in a clean checkout, a second side accent is not covered by the quotation waiver, and prerequisite failures stop early. The personal Impeccable skill validates; its original files are backed up in ~/.agents/skill-backups/impeccable/2026-11-19-reporting/. Physical-device gestures, screen-reader audio, deployment timezone and general PostgreSQL rollback remain unverified.

Current reader follow-up verification: the earlier 58 API tests (one PostgreSQL skip) and 21 tooling tests passed; the latest frontend changes pass all 16 web tests, including migration from legacy reverse-sort preferences, and all 72 browser cases. Typechecks, changed-file formatting/Svelte analysis, static policy and production build with fixture DATABASE_URL passed. The detector has no primary findings and two advisory notices. A final visual run passed 16 cases, including the 900px narrow-desktop article check, and retained 46 indexed captures in test-results/review-2026-11-19T16-55-19-488Z-wUNEnu/. The latest captures inspect contextual artwork, the single full-width empty-library view, right-aligned article controls and four-item mobile navigation with More. The article HTML sanitization boundary was unchanged. The verification recorded in this section is local; consult the PR linked from issue #8 for remote CI and PostgreSQL results. No deployment is claimed. Physical-device gestures and screen-reader audio remain unverified.

GitHub returned HTTP 403 for main branch protection on this private repository: plan upgrade or public visibility is required. Neither was changed. After access is available, require `verify` and `Design guardrails` while preserving existing protections. The feature PR contains the CI changes; consult its checks before merging. No repository-to-Railway deployment mapping is verified.

## Navigation and commands

Follow docs/agents/workflow.md before implementation; docs/agents/design-guardrails.md for UI work; CODING_STANDARDS.md and docs/agents/issue-tracker.md for review. Main files: packages/web/src/, scripts/, tests/ui/, tests/e2e/, DESIGN.md and .impeccable/design.json; live reader state: packages/web/src/lib/reader/live.ts and lib/realtime/state.ts; refresh architecture: packages/api/README.md and packages/api/src/application/sources/refreshSource.ts.

Install with pnpm install. Local PostgreSQL/migrations and API/web startup are described in workflow.md and justfile. pnpm check covers package/browser-tooling types. pnpm verify requires Node 24+ and a disposable TEST_DATABASE_URL. pnpm ui:review generates isolated, indexed fixture captures. Read command definitions in package.json rather than copying them here.

## Last reviewed

2026-11-24 — Single-query session lookup, route protections and outage verification recorded above.

2026-11-24 — Database query changes and disposable PostgreSQL verification recorded above.

2026-11-24 — Test suite cleanup and route test architecture recorded above.

2026-11-24 — Digests and notifications (epic #16, #28) recorded above.

2026-11-23 — Account export and deletion (issue #15) recorded above.

2026-11-23 — Settings follow-up and verification recorded above; earlier record follows.

2026-11-20 — Localization and settings implementation/verification recorded above. Earlier project record follows.

2026-11-19 — Consolidated the handoff and preserved the previous record in docs/history/. All retrospective improvements and the owner’s latest reader refinements are implemented. Issue #8 remains In progress for publication/review; the current verification evidence is above. The owner requested commit and PR publication; the next action is review of that PR, tracked through issue #8.
