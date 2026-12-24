# Frontend design guardrails

Before editing `packages/web/src`, read `DESIGN.md`, inspect the relevant rendered state and nearby controls, and identify the existing component/token to reuse. Keep presentation components free of client workflows and domain rules.

## Implement

Use existing shared styles and `ButtonIcon`, `Tip` (every tooltip), `TooltipContent`, `ReaderToolbar`, and Post action components. Preserve the palette, typography, icon language, navigation, responsive behavior and independent personal marks.

For a new variant, record in the issue or PR why existing variants cannot express the need, the intended contexts/states, the component/token owner, and desktop/mobile light/dark evidence. Update DESIGN.md and its sidecar with an intentional system extension. Extract patterns used at least three times with the same intent; keep distinct one-off variants local.

## Enforce

- `pnpm design:check` parses Svelte markup/CSS and TypeScript strings. It rejects unapproved arbitrary utility values, standard Tailwind color palettes, raw CSS colors/selected literal style values, undocumented palette tokens, copied primary/field/icon primitives, and direct Tooltip.Content outside its owner, and `title` attributes (or SVG `<title>`) on markup elements and Bits UI parts (`native-tooltip`). Use `Tip` for tooltips; `iframe`, `abbr` and `dfn` may keep `title` as their accessible name or expansion. The check also covers `<svelte:element title>` and literal object spreads (`{...{ title }}`). It cannot see a `title` hidden in a spread variable, or a local component that forwards a `title` prop to a native element; treat both as review items.
- `design-policy.json` lists exact incumbent exceptions with file/value/reason. It preserves existing documented geometry, shadows, media surfaces and prose. It is not permission to copy those values elsewhere. New exceptions need the variant justification above and code review. There is no automatic baseline update.
- `pnpm design:detect --github` uses the lockfile-pinned repository Impeccable dependency, independently of personal skills. Exit 2 (primary findings) and exit 1 (scan failures) fail CI. Advisory findings do not block. The blockquote side-tab exception is attached to its exact border declaration; unrelated accents in the same stylesheet remain checked.
- Both commands run in `pnpm verify` and the dedicated `Design guardrails` CI job. Hooks remain post-edit reminders, not an authorization or merge gate. Do not disable checks or add broad suppressions to make a failing design pass.
- Cursors are global: Tailwind preflight resets `button { cursor: default }`, so `packages/web/src/routes/layout.css` restores `cursor: pointer` for all interactive elements and `not-allowed` for disabled ones (text fields keep the text cursor). Do not add per-component `cursor-*` classes. `tests/ui/cursor.spec.ts` walks the reader, settings, notifications and digest pages and fails on any visible interactive element with the wrong computed cursor; extend its selector list when adding a new interactive role.

The static checks cover literal forms and known primitive signatures, not every computed class, indirect CSS alias, semantic token misuse or possible duplicate component. Policy/config/CI changes need the same review as application changes. These checks cannot establish visual quality.

## Verify rendered changes

Run `pnpm check`, `pnpm svelte:changed`, `pnpm test:ui`, and the relevant unit/build checks from workflow.md. Use existing fixture screenshots for Subscriptions, Source, Favorites, Later and Post at desktop/mobile sizes in both themes. Inspect the PNGs, keyboard focus, menus, selected and unselected marks, and changed loading/empty/error states; document the exact coverage and limitations in review evidence. Passing screenshots or a source regex scan alone does not meet this requirement.

## Merge enforcement

The `verify` check passes only when `Typecheck and tests` (with PostgreSQL), `Build and browser contracts`, `End-to-end smoke` and `End-to-end scenarios` all pass. The browser job uploads the screenshot artifact. The separate stable check is `Design guardrails`. Require both checks on main when branch protection is available, preserving any existing protection settings. On 2026-11-19 GitHub returned HTTP 403: branch protection requires a plan upgrade or a public repository for this private repository. Visibility was not changed. Until protection is enabled, CI reports failures but cannot prevent an administrator from merging.
