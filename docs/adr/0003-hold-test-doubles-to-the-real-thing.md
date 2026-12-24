# Hold test doubles to the real thing

A test double (a fake adapter or a mocked answer) is only used where something automatic compares it with what it replaces. The in-memory repositories run the same storage scenarios as the PostgreSQL ones. Every API answer that a browser test mocks is checked against the route's contract. CI also runs the end-to-end scenarios against the real API, PostgreSQL and Redis on each pull request. The rules between the reader's state modules live in one module, the reader session, so a test can run the real modules together instead of copying how the page connects them.

This costs extra test code and CI time, and a stricter fake: a seed that PostgreSQL could not hold now throws. We accept that because green tests had stopped meaning that the app works. On 2026-12-23 and 2026-12-24 we put deliberate bugs into the code and looked at what CI runs:

- **Storage:** 7 of 14 wrong SQL queries passed the whole API test suite, because most tests ran on the in-memory adapter and nothing compared it with PostgreSQL.
- **API answers:** renaming a field of `GET /feed` in the API failed no API or web unit test, and `pnpm check` passed too. The web app's types and the mocks were separate copies of the answer.
- **Reader page:** four of five wrong connections between state modules passed the browser suites. The rules were in `+page.svelte`, where no unit test loaded them.
- **End-to-end scenarios:** they did not run in CI, and broken ones went unnoticed twice.

## Considered options

- **Run every API test on PostgreSQL and drop the fake.** Rejected: most tests check application rules and gain from a fast store that needs no database. Shared scenarios keep that and still find the differences.
- **Generate the web client from the API.** Not needed for now: comparing the client's types with the contracts in `pnpm check` finds the same renames without a build step.
- **Test the reader's rules only in the browser.** Rejected: those suites passed with the bugs in place, and a failure there does not point to the rule that broke.
- **Run the end-to-end scenarios in the pre-push hook as well.** Rejected: they take minutes. The hook runs only the smoke test.

## Consequences

`packages/api/README.md` describes the storage scenarios and the contracts, and `docs/agents/workflow.md` the checks that use them. Two parts still depend on review: a new repository method needs a storage scenario, and a new rule between the reader's state modules belongs in the reader session. No check fails when either is missed.

Image assets, sign-in codes and sessions have no storage scenarios yet.

Agreed with the owner on 2026-12-24. Implemented in [PR #109](https://github.com/nborzunov/quietfeed-platform/pull/109) (storage), [PR #110](https://github.com/nborzunov/quietfeed-platform/pull/110) (contracts and CI) and [PR #111](https://github.com/nborzunov/quietfeed-platform/pull/111) (reader session).
