# Erase deleted accounts

Account deletion is the one exception to [ADR 0001](0001-retain-removed-domain-entities.md). A user who deletes their account intends to erase their data, so we physically delete it instead of marking it removed. The deletion happens immediately, in one transaction, once the user retypes their account email. It removes the user, their sessions, every Subscription (including removed ones), every UserPost (read state, Favorites, Later), and any sign-in codes for their email. It also removes Sources that no other user ever subscribed to, together with their Posts, because a Source followed by only one person reveals what that person reads. Sources that any other user ever subscribed to are shared crawl data and are kept. The same email can later register as a brand-new account.

One user data inventory (`packages/api/src/infrastructure/accounts/userDataInventory.ts`) drives both export and erasure. Every schema table must appear in it, and every table that references a user (by foreign key, by email, or through another user-linked table) must be erased. Guard tests enforce both rules, so new user data, such as Post notes, cannot be left out of export or erasure by accident.

Erasure runs safely alongside the crawler. Before deciding which Sources only this user followed, the transaction takes the same per-Source advisory lock that a refresh holds, then a row lock on each Source. An in-flight refresh therefore finishes first, and no one can subscribe to those Sources until the erasure commits. A scheduled refresh that was waiting on the lock finds the Source gone and does not re-create it.

Search copies of the erased Posts live in Elasticsearch ([ADR 0004](0004-elasticsearch-for-global-search.md)), and deletion doesn't wait for it. The sync job removes them, normally within seconds and otherwise once Elasticsearch is back. They can't be shown in the meantime, because every search result is loaded from PostgreSQL first.

After the transaction commits, we email the address a deletion notice. If that email fails, the deletion still stands. The log line records the user id only, never the email. We keep no tombstone, hashed email or other record of the deletion.

## Considered options

- **A 30-day recovery window** (Google-style pending deletion, cancelled by signing in). This was rejected for now because retyping the email already prevents accidents, and a recovery window needs a pending state, a purge job and a cancel flow. It remains an upgrade path if account takeover becomes a concern.
- **Soft deletion per ADR 0001.** This was rejected because it does not erase the data the user asked to remove.
- **Recording an anonymous analytics event.** This was deferred. When a separate analytics (OLAP) store exists, the delete use case may emit an `account_deleted` event that carries no email or user id, for example only a timestamp and the account's age. No hook is added before that store exists.

## Consequences

Erasure covers live systems immediately. Backups are not edited: copies taken before the deletion expire on the provider's schedule. Railway documents scheduled volume backups as kept for 6 days (daily), 27 days (weekly) and 89 days (monthly). Manual and locked backups do not expire on their own, so they must not be kept indefinitely. No repository-to-Railway deployment mapping or backup schedule has been verified yet. Confirm both before stating a retention period to users. Development mail logging (`consoleMailer`) does not print the address for deletion notices.

Agreed with the owner on 2026-11-23 and tracked in [issue #15](https://github.com/nborzunov/media-crawler-app/issues/15). The paragraph on search copies was added on 2026-12-24 with [issue #30](https://github.com/nborzunov/quietfeed-platform/issues/30).
