# Review references

For each changed area, review against these sources:

- `AGENTS.md`: domain rules belong to the API domain; client workflows and preferences belong to state modules or containers. Presentation components receive state and callbacks.
- `.cursor/rules/control-flow.mdc` and `.cursor/rules/domain-errors.mdc`: existing control-flow and entity-error conventions.
- `.cursor/rules/dangerous-actions.mdc`: every destructive action is confirmed in `ConfirmDialog` and styled with the red danger variant. Check new actions against it.
- `packages/api/README.md`: application/infrastructure boundaries, supported test seams, and PostgreSQL verification requirements.
- `CONTEXT.md` and the relevant `docs/adr/`: domain vocabulary and settled decisions.
- `DESIGN.md` and `docs/agents/design-guardrails.md`: UI consistency, shared components/tokens, variant justification, static policy exceptions, and rendered review evidence. Assess changed screens as well as code.
- `docs/agents/workflow.md` → Docs and onboarding review: a reader-facing change updates the Help guides and first-run steps it affects and records the review in the PR.
- `docs/agents/issue-tracker.md`: originating spec, confirmation, and handoff evidence.

Judge boundaries across files: business decisions should remain discoverable in their owning domain, and equivalent UI actions should share the surrounding interaction and visual treatment. Passing typechecks does not establish either property. Report automated failures separately from these judgement calls.

## Tests

The reasons are in [ADR 0003](docs/adr/0003-hold-test-doubles-to-the-real-thing.md). In review, check that:

- **A fake passes the same tests as the real thing.** A new or changed repository method has a scenario in `packages/api/src/test/storage/`, which runs on the in-memory adapter and on PostgreSQL. No check fails when the scenario is missing.
- **A mocked API answer follows the route's contract.** Browser specs import `test` from `tests/ui/test.ts`, which checks this. `offContract` and `rawServerText` are only for answers the API itself would never give.
- **Rules that connect state modules are in a tested module, not in a page or component.** For the reader that is `packages/web/src/lib/reader/session.ts`. Its tests run the real modules; only the API, the event stream, navigation, storage and timers are fake.
