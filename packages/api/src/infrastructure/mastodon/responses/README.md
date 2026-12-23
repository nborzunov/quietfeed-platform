# Recorded Mastodon responses

Recorded on 2026-12-23 from `mastodon.social` for Mastodon's own account, `@Mastodon`, without signing in.

- `account.json`: `accounts/lookup`, cut to the fields the reader uses.
- `not-found.json`: the 404 answer for an account that does not exist.
- `instance.json`: `api/v2/instance`, cut to what tells an instance from another site.
- `statuses-1.json`, `statuses-2.json`: two pages of `accounts/:id/statuses` (`limit=40&exclude_reblogs=true&exclude_replies=true`), cut to a few statuses and the fields the reader uses.

Boosts, replies to others and quoted people are written by hand in the tests, so no third party's posts are stored here.
