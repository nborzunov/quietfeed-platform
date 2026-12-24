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

The reasons are in [ADR 0003](docs/adr/0003-test-against-the-real-thing.md). In review, check that:

- **Storage is PostgreSQL.** Tests get their repositories from `testStorage`; nobody writes an in-memory version. A new or changed repository method has a scenario in `packages/api/src/test/storage/`. No check fails when the scenario is missing.
- **Job queues are BullMQ on Redis.** Tests get them from `testQueues` and run jobs with the app's own `register…Jobs`; nobody writes a queue or a copy of its retries. `queueStandIns.test.ts` finds a stand-in by the names of the queue methods. A new queue interface adds its methods to that list; no check fails when that is missed.
- **The app is connected in one place, `packages/api/src/app.ts`.** A feature's dependencies are required; one that can be off has a value that says so, never a missing field. A new job, hook or feature connected there has a check in `app.test.ts`. No check fails when that one is missing.
- **A mocked API answer follows the route's contract.** Browser specs import `test` from `tests/ui/test.ts`, which checks this. `offContract` and `rawServerText` are only for answers the API itself would never give.
- **The web suites have one stand-in API, `tests/stand-in/server.ts`.** A new rule in it, or a route the web app starts to use, has a scenario in `packages/api/src/test/webBehaviour/`, which also runs on the real routes. No check fails when the scenario is missing.
- **Rules that connect state modules are in a tested module, not in a page or component.** For the reader that is `packages/web/src/lib/reader/session.ts`. Its tests run the real modules; only the API (that stand-in), the event stream, navigation, storage and timers are fake.
