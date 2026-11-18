# API

From the repository root, use `pnpm api:dev` to run the API and `pnpm --filter api test` to run its tests. Run `pnpm --filter api exec tsc --noEmit` to check types.

Domain modules own Source identity and freshness, sign-in lifecycle decisions, and Post read-state policies. Application modules coordinate effects through injected dependencies. Infrastructure adapters handle PostgreSQL, DNS, HTTP, and feed parsing.

Source refresh fetches outside the transaction, then stores the Source, Posts, and subscriber UserPosts in one transaction. Preview and crawl use the same operation. New subscriptions begin caught up; refresh adds missing unread UserPosts without overwriting existing read states.

Tests exercise supported module interfaces. Stateful in-memory repository adapters make scenarios deterministic; their transaction tests do not establish PostgreSQL adapter behavior. Changes to database transaction semantics require verification against PostgreSQL as well.
