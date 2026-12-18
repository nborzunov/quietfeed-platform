# Source history (#49): final verification

Date: 2026-12-09. Integration branch `nborzunov/feat/source-history` at `400ae95` (all seven sub-issues merged: #50 PR #59, #52 PR #60, #57 PR #61, #58 PR #62, #53 PR #63, #54 PR #65, #55 PR #69). This report changes no product code.

Environment: Linux 7.3.7 (CachyOS), Node v26.14.0, pnpm 10.34.9, PostgreSQL 19.0 and Redis 7.4.12 in Docker (`media-crawler-app-db-dev`, `media-crawler-app-redis-dev`), the API (`tsx src/index.ts`, `NODE_ENV=development`) and Vite on the host. `docker compose` is not used on this machine.

**Result:** `pnpm verify` passes. On the real stack, a podcast feed, a WordPress blog and a Substack each loaded their older Posts after the first Subscription: all read, unread count unchanged at 0, 0 Notifications. Polling then found a genuinely new Post on a fixture feed, and it arrived unread with one Notification. No bugs found in #49's scope. With the owner's credentials (2026-12-10), a YouTube channel and a Spotify show loaded their whole history the same way, matching the provider's own counts (252 videos, 77 episodes), and Spotify polling goes through the Web API without duplicates.

## 1. `pnpm verify`

Run: `TEST_DATABASE_URL=<disposable database sh_verify_test> pnpm verify` at `400ae95`. Exit 0, 2 min 51 s.

| Stage                              | Result                                                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check:changed`                    | pass                                                                                                                                               |
| `localization:check`               | 0 violations                                                                                                                                       |
| `design:check`                     | 0 violations                                                                                                                                       |
| `design:detect`                    | 0 anti-patterns (2 advisory notes, not failures: the `rgb(0,0,0)` in `app.html` and the `clamp(1.5rem, 3vw, 1.9rem)` heading size in `layout.css`) |
| `check`                            | API `tsc` clean; `svelte-check` 0 errors, 0 warnings (4,360 files); tooling `tsc` clean                                                            |
| `test` (API)                       | 684 tests, 684 pass, 0 fail, 0 skipped (PostgreSQL tests ran against the disposable database; `REQUIRE_DATABASE_TESTS=1`)                          |
| `test` (web)                       | 299 tests, 299 pass, 0 fail                                                                                                                        |
| `test` (tooling)                   | 160 tests, 160 pass, 0 fail                                                                                                                        |
| `build`                            | pass                                                                                                                                               |
| `test:ui` (Playwright, 4 projects) | 318 passed, 22 skipped (the `@visual`-only and keyboard-only cases the dark desktop and light mobile projects skip by design), 0 failed, 0 flaky   |

## 2. Real-stack run

Fresh database `sh_verify_run` (created empty, then `pnpm db:migrate`). Nobody had followed any Source before. The API ran with `DEV_TRUSTED_FEED_HOSTS=127.0.0.1:8765` for the fixture feed and the defaults `OLDER_POSTS_CAP=1000` and `OLDER_POSTS_PAGES_PER_SECOND=2`. One account (`reader-a@example.test`) signed in through the dev code in the API log. For each Source it previewed the link, subscribed (`POST /feed`), and turned Notify on straight away (`PATCH /settings/subscriptions/notify`), so any Notification the load created would have been recorded.

Counts come from `source_histories`, `posts`, `user_posts` and `notifications` in the database, and from paging the Subscription's list through `GET /feed/posts` to its end.

| Platform                  | Source                                                                                      | Older Posts loaded (`source_histories.loaded`, pages) | Posts in the Subscription's list                  | Provider's own count            | Final state | Read | Unread total before → after | `user_posts` rows | Notifications |
| ------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- | ------------------------------- | ----------- | ---- | --------------------------- | ----------------- | ------------- |
| Full podcast feed (RSS)   | JS Party, `https://changelog.com/jsparty/feed`                                              | 361, 1 page                                           | 361, all read                                     | feed lists 361 items            | complete    | yes  | 0 → 0                       | 0                 | 0             |
| WordPress blog            | WordPress News, `https://wordpress.org/news/feed`                                           | 1,000, 10 pages                                       | 1,000, all read (2004-11-19 to 2026-12-08)        | REST API `X-WP-Total: 1127`     | capped      | yes  | 0 → 0                       | 0                 | 0             |
| Substack                  | Simon Willison's Newsletter, `https://simonw.substack.com/feed`                             | 202, 9 pages                                          | 202, all read (2022-11-04 to 2026-12-09)          | archive API: 9 pages, 202 posts | complete    | yes  | 0 → 0                       | 0                 | 0             |
| Plain RSS (local fixture) | `http://127.0.0.1:8765/feed.xml`, 30 items, no generator                                    | 30, 1 page                                            | 30, all read                                      | 30 items                        | complete    | yes  | 0 → 0                       | 0                 | 0             |
| YouTube channel           | 3Blue1Brown, `https://www.youtube.com/feeds/videos.xml?channel_id=UCYO_jab_esuFRV4b17AJtAw` | 252, 6 pages                                          | 252 stored, all read (2015-03-05 to 2026-12-08) ¹ | Data API `videoCount: 252`      | complete    | yes  | 0 → 0                       | 0                 | 0             |
| Spotify show              | Dan Carlin's Hardcore History, `https://open.spotify.com/show/72qiPaoDRf8HkGKEChvG5q`       | 77, 2 pages                                           | 77 stored, all read (2006-07-27 to 2026-07-31) ¹  | Web API `total_episodes: 77`    | complete    | yes  | 0 → 0                       | 0                 | 0             |

**Note (2026-12-10, #77):** WordPress News stopped at 1,000 as `capped` under the old rule, a cap of 1,000 older Posts per Source (`OLDER_POSTS_CAP`). #77 removed the cap and the `capped` state: the load now reads until the provider has no older page, so WordPress News would load all 1,127 posts and end `complete`. Migration 0014 turns a stored `capped` load into `complete` without loading the rest: a Source capped before #77 (here, WordPress News's 127 oldest posts) keeps the Posts it had. The other rows were below the cap and are unchanged.

¹ YouTube and Spotify (2026-12-10, run 5 below, database `sh_creds`): counts are from `posts` in the database, with 0 `user_posts` rows; the list was not paged through `GET /feed/posts`.

Timings from the API log (`component: older-posts`, "older Posts finished loading"): JS Party finished about 0.5 s after subscribing, WordPress News about 8 s (10 pages at 2 pages per second), the Substack about 4 s (9 pages).

Also checked:

- No duplicates: every Source's Posts have distinct ids and distinct links.
- New posts (`list=new`) is empty and the Unread filter on WordPress News returns 0 Posts, so the existing filters hide the loaded Posts.
- `user_posts` stayed empty for all four Sources: the loaded Posts are read by default, with no per-user rows (#50).
- The preview stays latest-only: it stores what the feed itself lists (361, 10, 20 and 30 Posts). Posts beyond the feed (990 for WordPress News, 182 for the Substack) arrive only after subscribing. For a full feed such as JS Party the feed already holds everything, so the load stores nothing new and ends `complete` after one page.

## 3. Polling still notifies

On the fixture feed, after its older Posts had finished loading (state `complete`, 30 Posts, all read, Notify on):

1. 10:22:40 UTC: added one item to the served file, "Fixture post 31 (new after older Posts loaded)", guid `fixture-31`, dated now.
2. Waited for the scheduled crawl; no manual refresh. The Source's refresh state showed the subscribe-time fetch at 10:22:29 (`manualAt`) and its next automatic poll due 15 minutes later. The fixture server logged the poll's `GET /feed.xml` at 10:38:03 UTC, and the Source's `attemptAt` moved to 10:38:02 while `manualAt` stayed at 10:22:29, so this was the automatic poll.
3. Result, read at 10:38:13 UTC:

| Check                                   | Before the poll        | After the poll                                                                                                     |
| --------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Posts of the Source                     | 30                     | 31                                                                                                                 |
| `user_posts` for the subscriber         | none                   | one row, `fixture-31`, `unread`                                                                                    |
| Unread total (`GET /feed/unread-total`) | 0                      | 1                                                                                                                  |
| New posts (`list=new`)                  | empty                  | "Fixture post 31 (new after older Posts loaded)", `read: false`                                                    |
| Notifications (`GET /notifications`)    | none, unread count 0   | one `new_post` for `fixture-31` from "Verification fixture feed", created 10:38:03.504 UTC, unread; unread count 1 |
| The source history                      | `complete`, 1 page, 30 | unchanged                                                                                                          |

The older Posts did not change: the other 30 stayed read with no per-user rows.

![The fixture Subscription after the poll: post 31 unread at the top, the older Posts read, New posts and the Notifications bell each show 1](2026-12-09-source-history/fixture-desktop-light-top.png)

In the screenshot the new Post has the unread marker and bold title, the older Posts below it have the read styling, and the New posts icon, the Subscriptions icon and the Notifications bell each show a badge of 1.

## 4. Screenshots

The WordPress News Subscription (1,000 older Posts, capped), at desktop (1440 × 960) and mobile (390 × 844), in light and dark. Taken with Playwright against the running dev web app, signed in as the account above.

|         | Light                                                                                 | Dark                                                                                |
| ------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Desktop | ![Desktop light, top of the list](2026-12-09-source-history/wp-desktop-light-top.png) | ![Desktop dark, end of the list](2026-12-09-source-history/wp-desktop-dark-end.png) |
| Mobile  | ![Mobile light, end of the list](2026-12-09-source-history/wp-mobile-light-end.png)   | ![Mobile dark, top of the list](2026-12-09-source-history/wp-mobile-dark-top.png)   |

What they show:

- The list opens on the newest Posts (8 Dec 2026, "WordPress 7.2 'Vince'") and scrolls back to November 2004 ("The New Theme System", 19 Nov 2004), loading page after page as the end is reached.
- Every Post has the read styling, and the sidebar shows no unread counts for any Subscription.
- At the end of the list, after the last Post: "Showing the 1,000 most recent posts from before you subscribed." It appears in all four, readable in both themes, and wraps on mobile without clipping.
- Nothing overlaps; the mobile tab bar stays at the bottom; the toolbar (refresh, Mark all as read, Notify bell, menu) is the same in both themes.
- Browser console: no errors on the WordPress list. The desktop runs log one `ERR_SSL_PROTOCOL_ERROR`: the sidebar icon of the fixture Source, whose image URL is `https://127.0.0.1:8765/favicon.ico` while the fixture serves plain http. It is the local fixture only.
- Not about #49: the long Subscription title "JS Party: JavaScript, CSS, Web Development" is cut off at the sidebar's edge with no ellipsis at desktop width.

## Bugs and observations

No bugs found in #49's scope. Outside it:

- RSS podcast feeds are stored with the kind `posts`: JS Party, a feed whose items carry audio enclosures and `itunes:` tags, shows under Posts, not Podcast. Only Spotify shows get `podcast`. This was already so before #49 (`main` classifies kinds the same way), so it is not a regression here.
- The long Subscription title "JS Party: JavaScript, CSS, Web Development" is cut off at the sidebar's edge with no ellipsis at desktop width (section 4).
- The fixture Source's image URL became `https://127.0.0.1:8765/favicon.ico` for an http feed, so the browser fails to load it. Seen only with the local fixture.

## 5. YouTube and Spotify: steps for the owner's credentials

These two checks need the owner's YouTube Data API key and Spotify app. They were run on 2026-12-10 with the steps below, on the integration branch at `51d28aa`.

**Results (2026-12-10):**

- **YouTube**, 3Blue1Brown (`UCYO_jab_esuFRV4b17AJtAw`): `source_histories` complete, 6 pages, 252 loaded, no error, about 30 s after subscribing. 252 Posts, 252 distinct links, 2015-03-05 to 2026-12-08. The channel's `videoCount` is 252.
- **Spotify**, Dan Carlin's Hardcore History (`72qiPaoDRf8HkGKEChvG5q`, market US): complete, 2 pages, 77 loaded, no error. 77 Posts, 77 distinct links, 2006-07-27 to 2026-07-31. The show's `total_episodes` is 77. The automatic poll 15 minutes later (12:51 UTC) left the count at 77, and the log has no fallback to the show's web page, so polling went through the Web API without duplicates.
- For both: `user_posts` 0 rows, unread total 0 → 0, Notifications 0 although Notify was on, and no "is not set" warning in the API log.
- The stack was stopped by PID and `sh_creds` was dropped afterwards.

### Settings

Add to `packages/api/.env` (never commit it):

```bash
YOUTUBE_API_KEY=<Google Cloud key with "YouTube Data API v3" enabled>
SPOTIFY_CLIENT_ID=<Spotify app client id>
SPOTIFY_CLIENT_SECRET=<Spotify app client secret>
SPOTIFY_MARKET=US   # optional; the country the catalog is read in
```

### Stack and a fresh database

From the repo root:

```bash
docker start media-crawler-app-db-dev media-crawler-app-redis-dev   # or the docker run commands in the run-media-crawler-app skill
timeout 60 bash -c 'until docker exec media-crawler-app-db-dev pg_isready -q -U root -d local; do sleep 1; done'
docker exec media-crawler-app-db-dev psql -U root -d local -c 'DROP DATABASE IF EXISTS sh_creds' -c 'CREATE DATABASE sh_creds'
BASE=$(grep -oE '^DATABASE_URL=postgres://[^/]*' packages/api/.env | cut -d= -f2-)
export DATABASE_URL="$BASE/sh_creds"
pnpm db:migrate
LOGS=/tmp/sh-creds; mkdir -p $LOGS
(cd packages/api && NODE_ENV=development node_modules/.bin/tsx src/index.ts > $LOGS/api.log 2>&1 &)
pnpm --filter web exec vite dev --port 5173 --strictPort > $LOGS/web.log 2>&1 &
timeout 90 bash -c 'until curl -s -o /dev/null localhost:3000 && curl -sf -o /dev/null localhost:5173; do sleep 1; done'
grep -c 'YOUTUBE_API_KEY is not set\|SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not set' $LOGS/api.log   # must print 0 after the subscriptions below
```

### Sign in and helpers

```bash
for k in YOUTUBE_API_KEY SPOTIFY_CLIENT_ID SPOTIFY_CLIENT_SECRET; do export $k="$(grep "^$k=" packages/api/.env | cut -d= -f2-)"; done   # for the provider checks below
EMAIL=owner-check@example.test; JAR=$LOGS/jar
curl -s -c $JAR -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\"}" localhost:5173/api/auth/sign-in/request; sleep 1
CODE=$(grep -o "sign-in code for $EMAIL: [0-9]\{6\}" $LOGS/api.log | tail -1 | grep -o '[0-9]\{6\}$')
U=$(curl -s -c $JAR -b $JAR -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"code\":\"$CODE\"}" localhost:5173/api/auth/sign-in/verify | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')

subscribe() {   # subscribe <link>: preview, subscribe, Notify on; prints the stored Source link
  curl -s -b $JAR -H 'content-type: application/json' -d "{\"userId\":\"$U\",\"rawRssLink\":\"$1\"}" localhost:5173/api/feed/preview > /dev/null
  L=$(curl -s -b $JAR -H 'content-type: application/json' -d "{\"userId\":\"$U\",\"rawRssLink\":\"$1\"}" localhost:5173/api/feed | python3 -c 'import json,sys; print(json.load(sys.stdin)["rssLink"])')
  curl -s -b $JAR -X PATCH -H 'content-type: application/json' -d "{\"rssLink\":\"$L\",\"notify\":true}" localhost:5173/api/settings/subscriptions/notify > /dev/null
  echo "$L"
}
state() {       # state <stored link>
  echo "unread total: $(curl -s -b $JAR "localhost:5173/api/feed/unread-total?userId=$U")"
  echo "notifications: $(curl -s -b $JAR "localhost:5173/api/notifications/unread-count?userId=$U")"
  docker exec media-crawler-app-db-dev psql -U root -d sh_creds -At \
    -c "select 'history', state, pages, loaded, coalesce(error,'') from source_histories where rss_link='$1'" \
    -c "select 'posts', count(*), count(distinct link), min(pub_date)::date, max(pub_date)::date from posts where rss_link='$1'" \
    -c "select 'user_posts', count(*), count(*) filter (where read_state='unread') from user_posts where rss_link='$1'" \
    -c "select 'notifications', count(*) from notifications"
}
```

### YouTube

Pick a channel (3Blue1Brown, channel id `UCYO_jab_esuFRV4b17AJtAw`, is one). There is no cap since #77: a channel with more than 1,000 videos also loads them all and ends `complete`.

```bash
state x | head -2                                   # unread 0, notifications 0 before
YT=$(subscribe 'https://www.youtube.com/channel/UCYO_jab_esuFRV4b17AJtAw'); echo $YT   # stored as .../feeds/videos.xml?channel_id=…
sleep 30; state "$YT"                               # repeat until history is complete
grep '"older-posts"' $LOGS/api.log | grep "$YT" | tail -3
# The channel's own count, to compare:
curl -s "https://www.googleapis.com/youtube/v3/channels?part=statistics&id=UCYO_jab_esuFRV4b17AJtAw&key=$YOUTUBE_API_KEY" | python3 -c 'import json,sys; print(json.load(sys.stdin)["items"][0]["statistics"]["videoCount"])'
```

### Spotify

Pick a show (any size: there is no cap since #77).

```bash
SP=$(subscribe 'https://open.spotify.com/show/<show id>'); echo $SP
sleep 30; state "$SP"                               # repeat until complete
grep '"older-posts"' $LOGS/api.log | grep "$SP" | tail -3
# The show's own count, to compare (app token, client credentials):
TOKEN=$(curl -s -u "$SPOTIFY_CLIENT_ID:$SPOTIFY_CLIENT_SECRET" -d grant_type=client_credentials https://accounts.spotify.com/api/token | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')
curl -s -H "Authorization: Bearer $TOKEN" "https://api.spotify.com/v1/shows/<show id>?market=US" | python3 -c 'import json,sys; print(json.load(sys.stdin)["total_episodes"])'
```

### What to record (add a row each to the table in section 2)

- The Source link as stored, and the provider's own count (`videoCount`, `total_episodes`).
- `source_histories`: final state (`complete`), `pages`, `loaded`, and `error` (should be empty).
- Posts for the Source: count, distinct links (equal to the count), date range.
- Read: `user_posts` rows for the Source stay 0 and the unread total stays 0 (before → after).
- Notifications: still 0, although Notify was on during the load.
- For Spotify, also that polling goes through the Web API: the next automatic poll (about 15 minutes after subscribing) adds no duplicate of an episode the load stored (the Post count does not grow unless the show published something).
- Stop afterwards: kill the listeners on 3000 and 5173 by PID, then `docker exec media-crawler-app-db-dev psql -U root -d local -c 'DROP DATABASE sh_creds'`.
