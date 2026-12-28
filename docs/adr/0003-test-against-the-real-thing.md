# Test against the real thing

API tests run on PostgreSQL, with the repositories the app uses; there is no in-memory version of them. Job queues in tests are BullMQ on Redis, and jobs run through the app's own handlers. A stand-in is only used where something automatic compares it with what it replaces: every API answer that a browser test mocks is checked against the route's contract. CI also runs the end-to-end scenarios against the real API, PostgreSQL and Redis on each pull request. The rules between the reader's state modules live in one module, the reader session, so a test can run the real modules together instead of copying how the page connects them.

This costs CI time, and API tests now need PostgreSQL and Redis. `pnpm test` starts both in Docker, so nobody has to set them up. We accept the cost because green tests had stopped meaning that the app works.

On 2026-12-23 and 2026-12-24 we put deliberate bugs into the code and looked at what CI runs:

- **Storage:** 7 of 14 wrong SQL queries passed the whole API test suite, because half of the tests ran on in-memory repositories that nothing compared with PostgreSQL.
- **API answers:** renaming a field of `GET /feed` in the API failed no API or web unit test, and `pnpm check` passed too. The web app's types and the mocks were separate copies of the answer.
- **Reader page:** four of five wrong connections between state modules passed the browser suites. The rules were in `+page.svelte`, where no unit test loaded them.
- **Job queues:** 15 hand-written queues stood in for BullMQ, and none was compared with it. They ran a hurried page twice where BullMQ runs it once, queued one email twice, and refused a dead-lettered email that BullMQ silently drops. One test file also had its own copy of the retry and give-up logic.
- **End-to-end scenarios:** they did not run in CI, and broken ones went unnoticed twice.

## Considered options

- **Keep the in-memory repositories and run shared scenarios on both.** Built first, then dropped. It found the differences, but left 1,396 lines of storage logic to change with every repository. Its speed was not worth that: with everything on PostgreSQL the API suite takes about 33 seconds instead of 23.
  The web suites' stand-in for the whole API (`tests/stand-in/server.ts`) is different, and does have shared scenarios. API tests can use PostgreSQL at little cost, so they need no second repository; a browser test would need the API, PostgreSQL and a fresh account each time, so some stand-in stays. Contracts check only the shape of its answers, and it had drifted: after unsubscribing, its unread total stayed at 4 while its own counts added up to 2. There is now one stand-in instead of two, and the same scenarios run on it and on the real routes.
- **Generate the web client from the API.** Not needed for now: comparing the client's types with the contracts in `pnpm check` finds the same renames without a build step.
- **Test the reader's rules only in the browser.** Rejected: those suites passed with the bugs in place, and a failure there does not point to the rule that broke.
- **Run the end-to-end scenarios in the pre-push hook as well.** Rejected: they take minutes. Since 2026-12-28 the hook runs only quick checks and related unit tests; the suites run in CI on the pull request.

## Consequences

`packages/api/README.md` describes the test storage and the contracts, and `docs/agents/workflow.md` the checks that use them. Tests start the app readers get: `buildApp` connects it, with stand-ins only for the providers, the image hosts and the mailer, and a feature's dependencies are required. Before this, six wrong connections in `index.ts` passed the type check, the API suite and the end-to-end scenarios.

Three parts still depend on review: a new repository method needs a test of what its callers rely on, a job or hook newly connected in `buildApp` needs a check in `app.test.ts`, and a new rule between the reader's state modules belongs in the reader session. No check fails when one is missed.

Agreed with the owner on 2026-12-24. Implemented in [PR #109](https://github.com/nborzunov/quietfeed-platform/pull/109) (storage), [PR #110](https://github.com/nborzunov/quietfeed-platform/pull/110) (contracts and CI) and [PR #111](https://github.com/nborzunov/quietfeed-platform/pull/111) (reader session).
