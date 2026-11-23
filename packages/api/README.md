# API

From the repository root, use `pnpm api:dev` to run the API and `pnpm --filter api test` to run its tests. Run `pnpm --filter api exec tsc --noEmit` to check types.

Domain modules own Source identity and freshness, sign-in lifecycle decisions, and Post read-state policies. Application modules coordinate effects through injected dependencies. Infrastructure adapters handle PostgreSQL, DNS, HTTP, and feed parsing.

Source refresh fetches outside the transaction, then stores the Source, Posts, and subscriber UserPosts in one transaction. Preview and crawl use the same operation. New subscriptions begin caught up; refresh adds missing unread UserPosts without overwriting existing read states.

Tests exercise supported module interfaces. Stateful in-memory repository adapters make scenarios deterministic; their transaction tests do not establish PostgreSQL adapter behavior. Changes to database transaction semantics require verification against PostgreSQL as well.

Account export and erasure (ADR 0002) both run from one user data inventory, `src/infrastructure/accounts/userDataInventory.ts`. To add a table that holds user data, add its inventory entry (export section or exclusion reason, plus erasure) and its seed rows in `src/test/support/accountDataFixtures.ts`. The guard tests fail until both exist. If the change alters an existing section's shape, update `EXPORT_COLUMNS` in the PostgreSQL test and bump `ACCOUNT_EXPORT_FORMAT_VERSION`.
