## Project Configuration

- **Language**: TypeScript
- **Package Manager**: pnpm
- **Add-ons**: tailwindcss, drizzle, ai-tools

---

You are able to use the Svelte MCP server, where you have access to comprehensive Svelte 5 and SvelteKit documentation. Here's how to use the available tools effectively:

## Available Svelte MCP Tools:

### 1. list-sections

Use this FIRST to discover all available documentation sections. Returns a structured list with titles, use_cases, and paths.
When asked about Svelte or SvelteKit topics, ALWAYS use this tool at the start of the chat to find relevant sections.

### 2. get-documentation

Retrieves full documentation content for specific sections. Accepts single or multiple sections.
After calling the list-sections tool, you MUST analyze the returned documentation sections (especially the use_cases field) and then use the get-documentation tool to fetch ALL documentation sections that are relevant for the user's task.

### 3. svelte-autofixer

Analyzes Svelte code and returns issues and suggestions.
You MUST use this tool whenever writing Svelte code before sending it to the user. Keep calling it until no issues or suggestions are returned.

Important rules:

- Avoid leaking Domain Logic to other layers, like application or infrastructure - We need to utilize DDD on api level as much as possible
- Avoid leaking Client state logic to components - we must move it out to container components or state. Regular components are just for presentation
- Rules between the reader's state modules ("when this changes, that loads again") go in the reader session, `packages/web/src/lib/reader/session.ts`, with a test in `session.test.ts`; `+page.svelte` only renders its stores, passes actions on and reports its lifecycle. For test storage and mocks, see "Tests" in `CODING_STANDARDS.md`.
- Dangerous actions, meaning anything that deletes or removes something from the account (deleting the account, unsubscribing, any future delete/remove/reset/revoke), must open `ConfirmDialog` first, and their buttons must use the red `dangerButtonClass`. See `.cursor/rules/dangerous-actions.mdc` and "Dangerous actions" in `DESIGN.md`.
- Tooltips: always `Tip`, never `title`. The first tooltip waits 400ms and its neighbours open at once; that timing lives only in `tooltip-timing.ts` and the one provider in `routes/+layout.svelte`, so never set a delay per tooltip. Use tooltips to declutter (full dates, exact counts, per-row metadata), never for the only copy of something needed to act. See `.cursor/rules/tooltips.mdc` and "Tooltips: timing and what goes in them" in `DESIGN.md`.
- Dialogs keep their content while closing: a modal stays on screen for its close animation, so clear its state on open, never on close, and read a body whose `open` comes from data that closing clears through `keepWhileClosing`. Test with `watchDialogClosing` (`tests/ui/closing.ts`). See "Dialogs keep their content while closing" in `DESIGN.md`.
- Forms, writes and feedback, five rules to check whenever you add a field, write, form, list or page: (1) pasting works like typing: normalise in the state setter, never with `maxlength`, and test with `paste()` from `tests/ui/clipboard.ts`; (2) deleting, removing and bulk changes that can't be undone open `ConfirmDialog` first (a reversible bulk change may offer Undo instead); (3) closing a form with something typed (Escape, overlay, ×, leaving) asks "Discard unsaved changes?"; (4) Back restores scroll: pages with scrolling panes export `snapshot` from `scrollMemory` (`lib/navigation/scroll-memory.ts`); (5) every write answers: failures are `toasts.error` unless shown inline in the open form, successes are `toasts.success` when the result isn't visible where the person acted (`lib/toasts/toasts.ts`). See `.cursor/rules/forms-and-feedback.mdc` and "Forms, writes and feedback" in `DESIGN.md`.

## Docs and onboarding

A reader-facing change reviews the Help guides (`help.guides` in `en.ts`) and the first run, updates what it affects, and records the review in the PR. See "Docs and onboarding review" in `docs/agents/workflow.md`.

## Project continuity

Before implementation, follow `docs/agents/workflow.md` for branch/worktree checks and verification. While working, run the narrowest check for what you changed (decision table and `pnpm test:related` in that file); the pre-push hook runs the quick ones again, and the full `pnpm verify` stages run in CI on the pull request. For UI changes, read `DESIGN.md`; for review, read `CODING_STANDARDS.md` and `docs/agents/issue-tracker.md`.

Read `CONTEXT.md` before exploring or changing this repository, then open its linked next issue and relevant ADRs. Repository issues are the task source of truth; keep acceptance checklists there. Read `docs/project-management.md` for board, phase, iteration, and switching conventions.

Before pausing, update the working state, verified checks and limitations, unresolved questions, next concrete action/issue, current phase and milestone links, and last-reviewed date in `CONTEXT.md`. Leave one unblocked issue Ready when GitHub is accessible. If access is blocked, record that explicitly rather than inventing an issue URL or claiming a board update. Preserve existing vocabulary, decisions, documentation, and unrelated working-tree changes. Do not infer Active/Paused state or deployment mappings from recent commits or names.

## Frontend design enforcement

Before changing UI, CSS, shared styling, or a component variant in `packages/web/src`, read root `DESIGN.md` and follow `docs/agents/design-guardrails.md`. Reuse the documented tokens and shared components, justify new variants in the review evidence, and verify the rendered result in both themes at desktop/mobile sizes. A passing detector does not replace visual inspection.
