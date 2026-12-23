# Recorded Bluesky responses

Recorded on 2026-12-23 from the public API (`https://public.api.bsky.app/xrpc`) for Bluesky's own account, `bsky.app`, without signing in.

- `profile.json`: `app.bsky.actor.getProfile`, cut to the fields the reader uses.
- `profile-missing.json`: the 400 answer for an account that does not exist.
- `author-feed-1.json`, `author-feed-2.json`: two pages of `app.bsky.feed.getAuthorFeed` (`limit=100&filter=posts_and_author_threads`), cut to a few of the account's own posts and the fields the reader uses. Cursors are as recorded.

Reposts, replies to others and quoted people are written by hand in the tests, so no third party's posts are stored here.
