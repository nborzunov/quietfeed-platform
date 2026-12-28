# Development and verification

## Branches and worktrees

Before edits, inspect `git status --short --branch` and `git worktree list --porcelain`. Check each relevant worktree's status before reconciling local changes. Keep existing feature work on its feature branch; when starting on main/master, create a feature branch before changing files.

`pnpm hooks:install` copies the checked-in branch guard into the shared Git metadata directory and installs an absolute hooks path, so protection survives branch switches and applies to linked worktrees. It also installs the `pre-push` gate described under [Before push](#before-push), runs during dependency installation, preserves active default hooks and an existing custom hooks path, and explains how to chain the guard there. The guard blocks main/master commits and detached HEAD commits. It is a local guardrail; server-side branch protection is separate and has not been configured by this workflow.

## Workspace environment setup

Run `pnpm setup` once to create missing environment files and install the shared Git hooks. Dependency installation also runs these steps through `prepare`. The shared `post-checkout` hook creates missing environment files automatically when Git/Orca creates a worktree, even when that branch predates the setup script. It also safely runs on ordinary checkouts. Existing custom hook paths and post-checkout hooks are preserved; the installer prints chaining instructions when needed.

`pnpm setup:env` can be run separately from the repository root. It copies `.env`, `packages/api/.env`, and `packages/web/.env` from the main Git checkout when available, otherwise uses the destination checkout's corresponding `.env.example`. The root `.env` is optional. Existing destination files and symlinks are never replaced. Generated files are ignored by Git, created with owner-only permissions, and their values are never printed. Template-based API setup generates a random local session secret once.

Copies retain the main checkout's connection settings, including its database; this does not create a database per workspace. Changing a main-checkout file later does not update existing workspace copies. Runtime installation, database provisioning and migrations remain separate.

## Local stack

`just up` (or `docker compose up -d --build`) starts PostgreSQL, Redis with append-only persistence, MinIO for the image archive (bucket `media-crawler-images`, console on :9001), two API instances and a Caddy proxy on `localhost:3000`, then the web dev server, whose `/api` proxy already targets port 3000. The web client sends every API request under `/api` so API routes never clash with pages such as `/settings` or `/unsubscribe`; the Vite proxy and the Caddy proxy strip the prefix, and the API's own routes have none. The instances mount `packages/api/src` and reload on edits; `just api-logs` follows both and `just api-restart 2` restarts one to check that the other keeps serving. Each instance applies migrations at start under a PostgreSQL advisory lock.

To run a single API on the host instead, use `just infra-up` (PostgreSQL, Redis and MinIO only) and `just api`. `REDIS_URL` defaults to `redis://localhost:6379`; Sentinel deployments use `redis+sentinel://host:26379,host2:26379/<master>`. `ADMIN_EMAILS` (comma-separated) lists who may open Bull Board at `/admin/queues`; everyone else gets 404. With `METRICS_TOKEN` set, `/metrics` exposes Redis reachability, per-queue dead-letter counts and email delivery counts to callers with the matching bearer token.

## Choosing checks

Run the narrowest check that covers what you changed. `pnpm verify` is slow, and its stages run in CI. It is never a routine "did I break anything" step during work.

| What changed                                                      | Run                                                                                                                                                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API domain or application code                                    | that feature's test files (`pnpm test:related <file>`)                                                                                                        |
| API route, schema or repository                                   | its test file, plus `pnpm check`                                                                                                                              |
| API contract (`packages/api/src/api/contracts/`)                  | `routeContracts.test.ts`, `pnpm check`, and `pnpm test:ui --project=desktop-light` (every browser mock is compared with the contracts)                        |
| Migration (`packages/api/drizzle/`) or schema                     | the PostgreSQL tests with a disposable `TEST_DATABASE_URL`: `src/infrastructure/db/digestsNotificationsSchema.test.ts` and the feature's `*.postgres.test.ts` |
| Web state or module (`lib/<feature>/*.ts`)                        | its unit test, plus `pnpm check`                                                                                                                              |
| Svelte or UI                                                      | `pnpm check` and the feature's Playwright spec on `desktop-light` and `mobile-dark`                                                                           |
| Interface or email text, `en.ts`                                  | `pnpm localization:check`                                                                                                                                     |
| Styles or components                                              | `pnpm design:check` (add the rendered check from design-guardrails.md)                                                                                        |
| Stand-in API (`tests/stand-in/`), a route the web app calls       | `pnpm test:related packages/api/src/test/webBehaviour/webBehaviour.test.ts`, then `pnpm test:ui --project=desktop-light`                                      |
| Build config, routes (`+page`, `+layout`), adapters, dependencies | `DATABASE_URL=postgres://fixture:fixture@127.0.0.1:1/unused pnpm build`                                                                                       |
| Tooling scripts (`scripts/*.mjs`, hooks)                          | the matching `node --test scripts/<name>.test.mjs`                                                                                                            |
| Docs only                                                         | `pnpm format:changed`                                                                                                                                         |

Always finish with `pnpm format:changed`. Combine rows when a change spans them.

### Feature-scoped tests

`pnpm test:related <file...>` maps files to tests and runs them: the same-name `*.test.ts` (and `*.postgres.test.ts`), tests that import the file directly, and the feature's Playwright specs. `pnpm test:changed` does the same for the working tree (`--base <ref>` for a committed range, `--staged` for the index). It prints the other checks the files call for and says so when a file has no related test.

- `--list` prints the plan and runs nothing. `--depth 2` also counts tests that import an importer; the default `1` keeps the set tight.
- `--ui` also runs the related specs on `desktop-light` and `mobile-dark`; without it the command prints the Playwright line.
- `-t <pattern>` filters by test name.

The feature-to-spec map lives in `scripts/related-tests.mjs`; add new specs there (a test fails until you do).

### Single files, names and specs

Run from the repository root.

```bash
# one API test file / one web test file / one tooling test
pnpm --filter api exec node --import tsx --test src/domain/digests/digest.test.ts
# an API test that stores or queues something: this also starts PostgreSQL and Redis, unless
# TEST_DATABASE_URL and TEST_REDIS_URL are set
pnpm test:related packages/api/src/api/digests.test.ts
pnpm --filter web exec node --experimental-strip-types --test src/lib/digests/state.test.ts
node --test scripts/verify.test.mjs

# by test name (works for all three runners)
pnpm --filter api exec node --import tsx --test --test-name-pattern 'weekly' src/domain/digests/digest.test.ts

# one Playwright spec, by title (-g), on one or two projects
pnpm exec playwright test tests/ui/digests.spec.ts --project=desktop-light
pnpm exec playwright test tests/ui/reader.spec.ts -g 'unread' --project=desktop-light --project=mobile-dark
```

Playwright projects are `desktop-light`, `desktop-dark`, `mobile-light` and `mobile-dark`; the dark desktop and light mobile projects run only `@visual` cases. Add `UI_SERVER=preview` after a build for a faster server.

### Before push

The installed `pre-push` hook (`pnpm hooks:install`, also run by `pnpm install`) runs the quick checks for the pushed files:

- `check:changed`, then as far as the files need them `localization:check`, `design:check`, `design:detect` and `check`, and last their related unit tests (`pnpm test:related`). It prints what it skipped and why. The full suites, the build and the browser tests run in CI on the pull request.
- Documentation-only pushes run only `check:changed`. Branch deletions and tag-only pushes run nothing.
- `SKIP_PRE_PUSH=1 git push` or `git push --no-verify` skips the hook in an emergency; the hook says so, and CI still runs everything.

`scripts/pre-push.mjs` holds the logic. Branches that predate the script keep the hook as a no-op.

## Checks

- `pnpm check`: typechecks API, web, and browser tooling.
- `pnpm test`: discovers package unit/service tests plus tooling tests. API tests run on PostgreSQL and Redis: without `TEST_DATABASE_URL` the run starts a disposable `postgres:17` container, without `TEST_REDIS_URL` a disposable `redis:7` container, and removes them afterwards; without Docker too, tests that store or queue something fail. Tests of Redis outages, events and rate limits start `redis:7` containers of their own on free ports, and the bucket test a disposable MinIO container; these skip when Docker is unavailable; the tests that start the whole app (`packages/api/src/app.test.ts`, and `packages/api/src/test/twoInstances.test.ts` for failures across two instances) also need `TEST_DATABASE_URL`.
- `TEST_DATABASE_URL=<disposable-database-url> pnpm verify`: every CI stage in one local run, not a working check. It runs both typechecks, all tests with PostgreSQL required, the production web build, browser tests against that build (`vite preview`), and the end-to-end smoke test. The PostgreSQL test applies migrations; use a disposable database.
- `pnpm exec playwright install chromium`: installs the browser used by the UI suite; CI installs Linux system dependencies too.
- `pnpm test:ui`: reader interaction contracts on light desktop and dark mobile using the stand-in API (`tests/stand-in/server.ts`), set up for each test by `readerFixture`. The reader polls, as when the live stream is down; a spec that needs live events calls `connectLiveEvents` (`tests/ui/live-events.ts`). Cases tagged `@visual` also run on dark desktop and light mobile, so screenshot coverage spans both viewport sizes and themes. On its own it uses the Vite dev server; `UI_SERVER=preview pnpm test:ui` serves an existing build instead, which is several times faster. Set `UI_TEST_PORT` when another checkout is using port 5187. Specs take `test` and `expect` from `tests/ui/test.ts`, never from `@playwright/test` (`scripts/ui-fixtures.test.mjs` checks): it compares every `/api` answer a test mocks, in `readerFixture` or in the spec's own `page.route`, with the API contracts, and fails the test when a field is missing, renamed or extra, or a failure is anything but the API's code. For an answer the API would never give, wrap that one answer: `rawServerText({...})` for server text the reader must never see, `offContract('why', {...})` for a proxy's page or a malformed body.
- `TEST_DATABASE_URL=<disposable-database-url> pnpm test:e2e`: end-to-end browser scenarios against the real stack (`playwright.e2e.config.ts`, `tests/e2e/`). It creates a scratch database next to `TEST_DATABASE_URL` (or `E2E_DATABASE_URL`), starts Redis in Docker, two API instances behind a round-robin proxy, the Vite dev server on a free port, a fixture RSS server and a file mail sink, and removes them afterwards. Scenarios: Notify → crawl → notification and email → opening the Post reads it; burst; cross-tab read/Favorite/Later sync and other readers' refreshes; Digest generation → feed → Digest page → history; global Email masking; turn off all; unsubscribe page and one-click; and a failure run that stops Redis and kills one API instance mid-run. It skips without Docker or PostgreSQL (in CI it fails instead), takes about six minutes and needs no UI lock (it avoids port 5187). Only its smoke test is part of `pnpm verify`; CI runs the other scenarios in the `End-to-end scenarios` job. Scenarios time-travel through SQL (a Source made due, a cooldown cleared, Digest Posts backdated) instead of waiting for schedules.
- `TEST_DATABASE_URL=<disposable-database-url> pnpm test:smoke`: the end-to-end cases tagged `@smoke`, about 20 seconds on the same stack. One reader signs in, follows a Source, opens a Post and finds their changes after a reload, all through the interface. Keep it short and free of crawls and schedules; other scenarios belong in the full suite.
- `pnpm verify:checks`, `pnpm verify:ui` and `pnpm verify:smoke`: individual stages of `pnpm verify` (stages are defined in `scripts/verify.mjs`). `verify:ui` needs no database.
- `pnpm ui:review`: runs the `@visual` cases in all four viewport/theme projects. Each run writes `test-results/review-<timestamp>-<id>/index.json`, screenshot paths and a local HTML report; interaction tests use a separate output directory.

CI runs the same stages as parallel jobs: the static stage in `Design guardrails` and `Localization guardrails`, `verify:checks` with a PostgreSQL service, `verify:ui` in the Playwright container that matches `@playwright/test`, and `verify:smoke` with a PostgreSQL service and the runner's Docker. One more job, `End-to-end scenarios`, runs the rest of `pnpm test:e2e`, which `pnpm verify` leaves out. A final `verify` job passes only when the last four pass. A newer push cancels a running verification.

**A merge isn't tested twice.** When Verify passes on a pull request, it leaves an artifact named after the exact code it tested (its Git tree, which includes `main` as it was then). On a push to `main`, the `Already verified` job looks for that artifact from a successful run of this repository (`scripts/already-verified.mjs`) and skips the other jobs, so Railway deploys at once. If `main` moved after the pull request's run, or the lookup fails, everything runs again.

Inspect the actual run before claiming CI passed. `pnpm check` and browser contracts do not establish visual quality.

## Docs and onboarding review

Every pull request with a reader-facing change (anything a reader sees, does or is told) reviews two things and records the result in the "Docs and onboarding review" section of the PR template:

- **Help guides** (`help.guides` in `packages/web/src/lib/i18n/en.ts`, shown at `/help`): when behaviour or a control's name changes, update the guides that describe it in the same PR. A new feature a reader has to learn gets a guide or a section.
- **First run** (`packages/web/src/lib/onboarding/state.ts` and `onboarding` in the catalog): update it only when an essential step changes, which is adding the first Subscription, landing on its Post list, or opening the first Post. Other features belong in the guides, not in the first run.

Write what was updated, or that both were reviewed and are still correct. `tests/ui/onboarding.spec.ts` covers the first run and Help; it cannot tell whether a guide's words are still true.

## Changed-file tools

`pnpm format:changed` formats changed tracked files and untracked files, respecting `.prettierignore`. `pnpm format:check` checks that same set. Both accept `--staged` or `--base <ref>`; base mode compares the merge-base to the working tree. Staged mode selects staged paths but formats the working files; review and restage intentional changes afterwards.

`pnpm svelte:changed` analyzes only changed Svelte files using the pinned local MCP handler. It accepts the same selection flags. Use `pnpm exec svelte-mcp list-sections` and `get-documentation <sections>` for targeted documentation; avoid repeatedly fetching entire sections already read. The only analyzer exception is the existing sanitized article HTML expression in `post-reader.svelte`; changes to its DOMPurify boundary in `reader/html.ts` require explicit review. Other raw HTML diagnostics fail the command.

Formatting or analysis of the entire repository is an explicit separate task. Keep unrelated local files out of commits.

## Design checks

Frontend changes follow `docs/agents/design-guardrails.md`. `pnpm design:check` enforces the exact-value policy; `pnpm design:detect --github` runs the pinned project detector and emits CI annotations. Full verification includes both. The dedicated `Design guardrails` job provides a stable required-check name in addition to `verify`; branch protection availability is recorded in the guardrails document. Browser contracts and artifact upload remain required parts of the existing workflow.

## Preflight and comparison revisions

`pnpm preflight` reports Node 24+ and disposable TEST_DATABASE_URL prerequisites without installing or provisioning anything. `pnpm test`, `pnpm build`, `pnpm ui:review` and `pnpm verify` check their own prerequisites before starting; standalone builds need DATABASE_URL. Full verification defaults DATABASE_URL to the disposable TEST_DATABASE_URL when no explicit build value is provided.

`pnpm check:changed` runs existing formatting and Svelte analysis together. Locally it checks working changes by default; pass `--base <ref>` for a committed range. CI fetches full history and sets CHECK_BASE to the PR base SHA or the push before SHA. A first push with a zero before SHA checks all tracked files. CI without a comparison revision fails instead of silently inspecting a clean working tree. Keep builds, type generation and fixture browser runs sequential where they share SvelteKit output.

Review capture indexes remain available after later interaction runs. Read the index to find screenshots rather than relying on a hard-coded output folder. The fixtures match exact API path prefixes and expose signed-out state; a request to a route the stand-in lacks fails the test. Reuse them instead of broad `**/auth/**` mocks that also intercept source modules.

## Localization guard

Run `pnpm localization:check` before handoff. It finds text for readers written outside the catalogs: `packages/web/src/lib/i18n/en.ts` for the web app and `packages/api/src/infrastructure/i18n/en.ts` for emails and exports. `--why` prints how each text reaches a reader. Add a whole message or interpolation function to the catalog instead of composing translated fragments or interpolating internal identifiers into copy. Preserve external Source content and technical identifiers.

The shared pre-commit hook runs `node scripts/localization-check.mjs --staged` after the feature-branch guard. It reads indexed source, so unstaged edits cannot hide staged inline copy. Run `pnpm hooks:install` after updating hook tooling. The installer repairs missing configured hook directories, updates its owned shared hook, and preserves existing custom hooks; follow its chaining instruction for a custom hook. Older branches without the checker retain the branch guard.

CI runs the full-source guard and its adversarial tests in the Localization guardrails job; `pnpm verify` also runs the guard. Checker details, supported sinks and limits are documented in [localization.md](localization.md). Treat those boundaries as part of the policy; extend fixtures when adding new ways to display copy. A passing checker complements code review and does not prove arbitrary runtime dataflow is localized.
