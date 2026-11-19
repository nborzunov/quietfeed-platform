# Development and verification

## Branches and worktrees

Before edits, inspect `git status --short --branch` and `git worktree list --porcelain`. Check each relevant worktree's status before reconciling local changes. Keep existing feature work on its feature branch; when starting on main/master, create a feature branch before changing files.

`pnpm hooks:install` copies the checked-in branch guard into the shared Git metadata directory and installs an absolute hooks path, so protection survives branch switches and applies to linked worktrees. It also runs during dependency installation, preserves active default hooks and an existing custom hooks path, and explains how to chain the guard there. The guard blocks main/master commits and detached HEAD commits. It is a local guardrail; server-side branch protection is separate and has not been configured by this workflow.

## Checks

- `pnpm check`: typechecks API, web, and browser tooling.
- `pnpm test`: discovers package unit/service tests plus tooling tests. The PostgreSQL test skips without `TEST_DATABASE_URL`.
- `TEST_DATABASE_URL=<disposable-database-url> pnpm verify`: runs both typechecks, all tests with PostgreSQL required, the production web build, and browser tests. The PostgreSQL test applies migrations; use a disposable database.
- `pnpm exec playwright install chromium`: installs the browser used by the UI suite; CI installs Linux system dependencies too.
- `pnpm test:ui`: reader interaction contracts across desktop/mobile and light/dark themes using per-test API fixtures.
- `pnpm ui:review`: generates the review screenshots described in `DESIGN.md`.

CI executes the same `pnpm verify` entry point with a PostgreSQL service. Inspect the actual run before claiming CI passed. `pnpm check` and browser contracts do not establish visual quality.

## Changed-file tools

`pnpm format:changed` formats changed tracked files and untracked files, respecting `.prettierignore`. `pnpm format:check` checks that same set. Both accept `--staged` or `--base <ref>`; base mode compares the merge-base to the working tree. Staged mode selects staged paths but formats the working files; review and restage intentional changes afterwards.

`pnpm svelte:changed` analyzes only changed Svelte files using the pinned local MCP handler. It accepts the same selection flags. Use `pnpm exec svelte-mcp list-sections` and `get-documentation <sections>` for targeted documentation; avoid repeatedly fetching entire sections already read. The only analyzer exception is the existing sanitized article HTML expression in `post-reader.svelte`; changes to its DOMPurify boundary in `reader/html.ts` require explicit review. Other raw HTML diagnostics fail the command.

Formatting or analysis of the entire repository is an explicit separate task. Keep unrelated local files out of commits.
