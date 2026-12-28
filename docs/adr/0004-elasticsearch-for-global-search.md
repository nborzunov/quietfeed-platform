# Elasticsearch for global search

Global search finds any Post a reader may see by its title or text. Elasticsearch matches and ranks; PostgreSQL stays the source of truth and decides what each reader may see. The owner chose this for the search experience: word forms in English and Russian, typo tolerance, ranking and highlights in one place. PostgreSQL full-text search was fast enough (2–60 ms typically and 451 ms at worst on 370,000 synthetic Posts) and would have added no service, so this is a deliberate choice, at roughly $10 a month in production.

- **What the index holds.** One document per Post: its id, Source, title, plain text and date. No user data and no Kind. PostgreSQL first lists what the reader may see, Elasticsearch searches inside that, and the results are loaded from PostgreSQL again, so a Post that is gone can't be shown.
- **Keeping it current.** A PostgreSQL trigger on `posts` records "this Post's copy may be out of date" in the same transaction as the write. The `search.sync` job copies the changes every 5 seconds and carries each row's revision as the document version, so a late write never replaces a newer one.
- **When it is down.** Only global search fails, with its own message. Reading, the title filters, crawling, account deletion and `/health/ready` don't depend on it. Changes wait in PostgreSQL and are copied once it is back. After 10 minutes the job tells the owner through Sentry.
- **No backups.** The index is rebuilt from PostgreSQL with `search:rebuild` while the app runs.
- **One node, behind a switch.** `SEARCH_ENABLED` shows search to readers. Turning it off hides search without deploying older code.

## Considered options

- **PostgreSQL full-text search.** It needs no second store and no sync. Rejected for the reasons above; it remains the way back if Elasticsearch isn't worth its cost.
- **Writing to both stores from the application.** Rejected: a crash between the two writes loses a Post from search silently.
- **Recording changes in the repositories instead of a trigger.** Rejected: every present and future way to write Posts would have to remember it. The trigger also skips the unchanged Posts that each crawl writes again.
- **Keeping each reader's Subscriptions and saved Posts in the index.** Rejected: subscribing, saving and account deletion would then have to wait for it.
- **The official Elasticsearch client.** Rejected: its errors carry the request, which holds the reader's words. A small client over `fetch` keeps them out of logs and error reports.

## Consequences

This adds the repository's first triggers and a service to run and watch. A new searchable column must be added to the trigger. A change to how text is indexed needs a rebuild, and so does restoring PostgreSQL from a backup. Search can lag a crawl by a few seconds. [ADR 0002](0002-erase-deleted-accounts.md) covers how search copies of erased Posts are removed.

The search text is in the page address (`/search?q=…`), so reload, Back and bookmarks work. The API receives it in a request body, which is not logged.

Agreed with the owner on 2026-12-24 in [issue #30](https://github.com/nborzunov/quietfeed-platform/issues/30).
