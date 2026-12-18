# Research: the 1,000-Post cap per Source (2026-12-10)

Question from the owner: why do we cap a Source at 1,000 Posts? Is that too much for the database? Will a Source ever reach it? Should the cap limit only the one-time load of older Posts, or every Post a Source holds? Should polling ever stop for a Source that hit the cap?

Read at: branch `nborzunov/feat/source-history` at `c7b264b`, and PR #78 (`origin/nborzunov/feat/source-history-77-crawl-cap` at `dae5c1a`). Web sources were read on 2026-12-10. Every number marked **estimate** is my own arithmetic, not a measurement. Paths are relative to the repository root, and `api/` means `packages/api/src/`.

Terms used below:

- **Older Posts load**: the one-time background load of a Source's past Posts after its first Subscription (`SourceHistory`).
- **Crawl**: one poll of a Source's feed (preview, manual refresh, or the automatic poll every 15 minutes or more).
- **Floor**: in PR #78, the publication date of a Source's 1,000th-newest stored Post. A crawl does not store an unstored Post dated on or before it.
- **Tombstone**: a small record that an item was deliberately dropped, so a later crawl does not store it again as new.

---

## Short answer, in plain words

1. **Why 1,000?** It was a product choice made on 2026-12-07/08: "load the older posts too, up to 1,000". The number limits how long the one-time load runs and how much it asks of YouTube, Spotify and blogs. It was never sized from a database limit. Nothing in the spec or tickets derives it from storage (#49 spec).
2. **Is it too much for the database?** No. A Post with its indexes takes about 1.4 KB in our real local data, and perhaps 5–10 KB for long show notes or full articles (estimate). So 1,000 Posts are about 1.5–10 MB per Source. Post lists do not get slower with more Posts, because they read only one page from an index. Two things do grow with the Source's size: the total count on a list's first page, and title search. Both stay in the tens of milliseconds even at 100,000 Posts (estimate). The real costs lie elsewhere: archived images, and big feeds being rewritten on every poll (section 2).
3. **Will a Source reach 1,000?** Most won't. The average podcast has about 52 episodes. But big Sources do exist and are easy to find. _The Daily_ lists 3,064 episodes in its feed, _In Our Time_ lists 1,129, the BBC News YouTube channel shows about 34K videos and WordPress News has 1,127 posts. Most news and blog feeds list only their latest 10–30 items, so for them only the older-Posts load can reach the cap.
4. **Cap only the load, or all Posts?** My recommendation: **cap only the one-time load** (the behaviour before #77), keep every new Post that polling finds, and delete nothing. Capping every crawl (PR #78) creates hard problems. An old item that was left out can come back as "new" and notify people. A real late item can be silently lost. Fixing that properly needs a stored cut-off per Source. And it saves only a few MB, for a few rare Sources.
5. **Should polling stop when a Source has 1,000 Posts?** No. A Source with 1,000 Posts is usually the most active one, such as a daily show. If polling stopped, its subscribers would **never get another new Post or Notification** from it. Readers that pause polling do it when _nobody is reading_ (NewsBlur stops fetching a feed when all its subscribers have been away for 7 days), never because the feed is big. Our crawler already polls quiet Sources less often (15 minutes up to 12 hours) and polls only Sources that someone follows.

---

## 1. Why the cap exists in this repo

**The spec.** #49 ("Full Source history on subscribe", owner-confirmed spec) says: "Up to **1,000** Posts per Source (configurable), limited by count only, never by date. The cap only limits how far back the crawl goes: polling keeps adding new Posts, and nothing is deleted." It also says older Posts "start read for everyone and never create Notifications". The load runs on "a separate queue, one page per job, global concurrency 1, **2 pages per second**". (`gh issue view 49`). The spec gives no reason for the number 1,000. It reads as a bound on the size of the load, not on storage.

**The code (integration branch).**

- `api/domain/sources/sourceHistory.ts:4` `DEFAULT_OLDER_POSTS_CAP = 1_000`. The class comment at `:30-35` says "The cap limits only how far back the load goes; polling keeps adding new Posts and nothing is deleted."
- `api/domain/sources/sourceHistory.ts:162-196` `takePage` keeps Posts published before the load started, cuts them at `cap - loaded`, and sets the state to `capped` when it reaches the cap before the oldest Post.
- `api/infrastructure/config/configPlugin.ts:64` `OLDER_POSTS_CAP` (default 1,000, min 1) and `:66` `OLDER_POSTS_PAGES_PER_SECOND` (default 2). `api/infrastructure/history/historyJobs.ts:15` `DEFAULT_OLDER_POSTS_PAGES_PER_SECOND = 2`, `:35` the BullMQ limiter and `:136` `concurrency: 1`.
- `api/application/sources/olderPosts.ts:201` applies `takePage` with `deps.cap`. `:313-318` queues the loaded Posts' thumbnails for archiving at low priority (`olderImageUrls`).
- `api/application/sources/refreshSource.ts:84` the crawl stores **every** listed item (`deps.posts.saveAll(posts)`), so the cap does not touch crawls on this branch.

**The decisions.**

- #54, owner decision 2026-12-09: "keep every item a full feed lists... The 1,000 cap only limits the older-Posts load". A 3,000-episode podcast therefore ends with 3,000 Posts (`gh issue view 54 --comments`; also in `CONTEXT.md:14`).
- #77, owner decision 2026-12-10 in the review of #76: "a crawl is capped at 1,000 too. This replaces the 'Keep all' decision of 2026-12-08." (`gh issue view 77`).
- PR #78 implements #77. `newestPosts` keeps the 1,000 newest by date. `crawlPosts` adds the floor (`api/domain/posts/newestPosts.ts:16-70` on the PR branch), using `PostRepository.newestPublishedAt` (`postgresPostRepository.ts` on the PR branch). After three review rounds it has open findings (section 6c).

**Per-user state is sparse, so Posts cost per Source, not per subscriber.** Since #50, a `user_posts` row exists only when a reader's state differs from the default (read, no Favorite or Later, no playback). See the #49 spec ("Per-user state") and `api/infrastructure/db/schema.ts:296-357`. Older Posts create no per-user rows (`sourceHistory.ts:31-33`). So 1,000 older Posts cost the same whether one person follows the Source or 10,000 do. The #50 benchmark seeded 300 Subscriptions × 1,000 Posts and 10,000 other readers, and every list answered in 2–8 ms (`docs/perf/2026-12-08-post-list-plans.md:3-7`).

**Schema facts that matter for the options** (`api/infrastructure/db/schema.ts`):

- `posts` at `:166-202`: `id` text PK (globally unique, `:169`), `rss_link`, `title`, `link`, `pub_date`, `content`, `content_snippet`, `summary`, `image_url`, `discovered_at`. Indexes: PK, `posts_id_rss_link_unique` (`:188`), `posts_rss_link_idx` (`:189`), `posts_rss_link_discovered_at_idx` (`:190`) and `posts_rss_link_published_idx` on `(rss_link, coalesce(pub_date,'-infinity'), id)` (`:195`). That makes five index entries per Post.
- `user_posts`, `digest_posts` and `notifications` reference `posts(id, rss_link)` with plain foreign keys and no `ON DELETE` (`:329`, `:421`, `:466`). Deleting a Post that any of them reference fails.
- `docs/adr/0001-retain-removed-domain-entities.md`: "Sources, Posts, Subscriptions, and personal Favorite and Later records must be retained when removed, using a removed/deleted state rather than physical deletion." Any option that deletes Posts goes against this ADR and needs a new one.

## 2. Database cost

### Measured (local dev database, 2026-12-10)

From `media-crawler-app-db-dev` (`pg_relation_size`, `pg_indexes_size`, `pg_column_size`):

|                                    | Value                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Posts / Sources                    | 1,212 / 3 (slowboring.com 1,000 capped, simonw.substack.com 202, a Bear blog 10)                                                                       |
| Heap / indexes / total incl. TOAST | 688 kB / 672 kB / 1,608 kB                                                                                                                             |
| Per Post, all in                   | **≈1.36 KB** (≈0.57 KB heap + ≈0.55 KB indexes + TOAST/free space)                                                                                     |
| Average row (`pg_column_size`)     | 591 B; 545 B for Substack archive Posts (description only); 5,402 B for the full-text Bear blog; max 8,336 B                                           |
| Index sizes                        | `posts_rss_link_published_idx` 288 kB, `posts_id_rss_link_unique` 208 kB, `posts_pkey` 144 kB, the other two 16 kB each (deduplicated `rss_link` keys) |

These Posts are light. Archive items carry only a description, and the average `content` is 96 characters. The Older Posts of WordPress (the REST excerpt) and Substack (the description) are light by design (`CONTEXT.md:14-15`). Podcast show notes are heavier. _The Daily_'s feed is 20.9 MB for 3,064 items, about 6.8 KB of XML per item (fetched 2026-12-10, `https://feeds.simplecast.com/54nAGcIl`). PostgreSQL compresses and moves values out of line above about 2 kB (TOAST, https://www.postgresql.org/docs/current/storage-toast.html).

### Estimate per Source (all in: heap, TOAST, five indexes)

| Posts per Source | Light (≈1.4 KB, measured) | Show notes (≈5 KB, estimate) | Full articles (≈10 KB, estimate) |
| ---------------- | ------------------------- | ---------------------------- | -------------------------------- |
| 1,000            | 1.4 MB                    | 5 MB                         | 10 MB                            |
| 10,000           | 14 MB                     | 50 MB                        | 100 MB                           |
| 100,000          | 140 MB                    | 500 MB                       | 1 GB                             |

For scale, the Railway PostgreSQL volume is 5,000 MB (`.railway/railway.ts:38-43`). A thousand Sources at the cap would take about 1.4–10 GB (estimate). That matters only if many followed Sources are that large, which the averages in section 4 make unlikely.

### How queries scale with Posts per Source

- **List pages do not depend on Source size.** A Subscription list reads `posts_rss_link_published_idx` backwards with the keyset cursor. "Page 20 reads 50 index entries, not the 1,000 Posts". New posts and Topics merge each Source's top rows and then sort about 500–5,100 candidates. "No list depends on how many Posts a Source has." (`docs/perf/2026-12-08-post-list-plans.md:7`). B-tree depth grows with the log of the row count, so 100,000 Posts add at most one index level (general B-tree property, estimate).
- **Counts grow linearly.** `countList` counts every Post of the list's Sources (`api/infrastructure/userPosts/postgresUserPostRepository.ts:410-434`). Measured: "A Subscription's first-page count reads all of that Source's Posts (about 1,000 entries, 0.4 ms)" (#50 comment). A Topic count over 100,000 Posts takes about 16 ms (`docs/perf/...:7`). Extrapolated linearly (estimate), a 10,000-Post Source counts in about 4 ms and a 100,000-Post Source in about 40 ms. This runs on the first page only.
- **Title search grows linearly.** It uses `ilike(posts.title, '%…%')` with no trigram index (`postgresUserPostRepository.ts:159`, `:352`, `:430`), so it scans the titles of every Post in scope. At 1,000 Posts per Source this is cheap. At 100,000 it would want a `pg_trgm` index (estimate, not measured).
- **Writes: the real cost of big feeds.** `saveAll` upserts every item listed in the feed on every crawl, with `ON CONFLICT DO UPDATE` and no "only if changed" condition (`api/infrastructure/posts/postgresPostRepository.ts:172-209`, called at `refreshSource.ts:84`). PostgreSQL writes a new row version for every `UPDATE`, even one that changes nothing. That is why `suppress_redundant_updates_trigger` exists (https://www.postgresql.org/docs/current/functions-trigger.html). So a 3,064-item feed polled every 15 minutes rewrites about 3,000 rows per poll, roughly 290,000 row versions a day, which vacuum then has to clean up (estimate). This depends on **how many items the feed lists**, not on how many Posts we keep. PR #78 does not change it: it still passes the stored Posts the cap left out to `saveAll` for corrections (PR diff of `refreshSource.ts`). Separately, the crawler sends no `ETag` or `If-Modified-Since` (no match in `api/` outside image code), so it downloads the whole 20.9 MB feed on each poll. Polling slows to as rarely as every 12 hours only while a Source has nothing new (`api/domain/sources/refreshPolicy.ts:14`, `:52-56`).
- **Images are likely bigger than rows.** The daily backfill pages through _all_ Posts and archives their images (`api/application/images/backfillImages.ts:11-17`, scheduled daily at `api/infrastructure/images/imageJobs.ts:40`). One Post can carry up to one main image and 20 inline images, each stored as the original plus 160, 480 and 1200 px WebPs (`docs/deployment.md:98-100`). The MinIO volume is 5,000 MB (`.railway/railway.ts:26-31`). A YouTube older Post's image is `mqdefault.jpg` (`api/infrastructure/youtube/youtubeOlderPosts.ts:179`), which was 10,303 bytes for one sample video. So 1,000 videos come to about 15–25 MB with variants (estimate). Full-text blog Posts with inline photos could reach about 1 MB per Post, or about 1 GB per 1,000 Posts (estimate, using the 325 KiB per image example in `docs/deployment.md:100`). Podcast episodes usually share the show artwork, and identical URLs are deduplicated (`docs/deployment.md:100`).

## 3. Provider limits and how long a load takes

| Provider                                   | Page size                                                   | Cost / limit                                                                              | 1,000 Posts                                          | 10,000 Posts      | Source                                                                                                                                                                                                           |
| ------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube Data API v3 (`playlistItems.list`) | 50 max ("Acceptable values are 0 to 50")                    | 1 unit per call; 10,000 units/day default for all endpoints other than search and upload  | 21 calls (1 to find the playlist), 21 units, ≈10.5 s | 201 units, ≈100 s | https://developers.google.com/youtube/v3/docs/playlistItems/list, https://developers.google.com/youtube/v3/determine_quota_cost; repo: `youtubeOlderPosts.ts:12`, `:45-52`                                       |
| Spotify Get Show Episodes                  | 50 max, `offset` paging                                     | Rolling window, numbers "not published and are subject to change"; 429 with `Retry-After` | 20 calls, ≈10 s                                      | 200 calls, ≈100 s | https://developer.spotify.com/documentation/web-api/reference/get-a-shows-episodes, https://developer.spotify.com/documentation/web-api/concepts/rate-limits; repo: `api/infrastructure/spotify/spotifyApi.ts:6` |
| WordPress REST `/wp/v2/posts`              | `per_page` "capped at 100"; `X-WP-Total`, `X-WP-TotalPages` | None documented                                                                           | 10 calls, ≈5 s                                       | 100 calls, ≈50 s  | https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/; repo: `CONTEXT.md:14`                                                                                                                   |
| Substack `/api/v1/archive`                 | 25 (larger limits refused with 400)                         | Undocumented API; repo checked it live on 2026-12-09                                      | 40 calls, ≈20 s (slowboring.com: 1,000 in 40 pages)  | 400 calls, ≈200 s | `CONTEXT.md:15` (no first-party docs; **not independently verified**)                                                                                                                                            |
| Full RSS feed                              | whole feed in one request                                   | n/a                                                                                       | 1 call (_The Daily_: 20.9 MB)                        | n/a               | measured 2026-12-10                                                                                                                                                                                              |

Times assume the repo's 2 pages per second, global across all instances (`configPlugin.ts:66`, `historyJobs.ts:35`, `:136`). Because the queue is **global with concurrency 1**, one huge load holds up every other Source's first load. A 100,000-Post Substack would take 4,000 pages, about 33 minutes. A 34K-video channel would take about 681 pages and quota units (about 7% of the daily default) and about 6 minutes (estimate). #57's "move this Source's next page to the front" helps the reader who is waiting, not the others (`CONTEXT.md:11`). The cap is what keeps one Source from taking over this queue and the YouTube quota. That is the strongest reason to keep a cap **on the load**.

Polite polling: FreshRSS will not let its global refresh interval go below 20 minutes, partly "to protect the wider RSS ecosystem", and allows 15 minutes per feed (https://freshrss.github.io/FreshRSS/en/users/09_refreshing_feeds.html). Overcast updates feeds "at varying intervals from a few minutes to 24 hours, depending on their popularity" and obeys standard HTTP caching headers (https://overcast.fm/podcasterinfo). Our 15-minute floor with backoff (`refreshPolicy.ts:14`) is in line with these. Conditional GET is the missing politeness piece (section 2).

## 4. Is reaching 1,000 realistic?

**Usually not.** Listen Notes counts 3,842,449 podcasts and 198,549,870 episodes as of 2026-12-05 (https://www.listennotes.com/podcast-stats.md). That is about 52 episodes per podcast on average (my division). Listen Notes gives no distribution, so the share above 1,000 is **not verified**.

**But large Sources are common among popular ones.** Checked on 2026-12-10:

| Source                           | Items                                                                     | How checked                                                                        |
| -------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| _The Daily_ (NYT) podcast feed   | **3,064** items in the feed, oldest dated 17 Jan 2017, 20.9 MB            | counted `<item>` in `https://feeds.simplecast.com/54nAGcIl`                        |
| _In Our Time_ (BBC) podcast feed | **1,129** items, 4.6 MB                                                   | `https://podcasts.files.bbci.co.uk/b006qykl.rss`                                   |
| _Up First_ (NPR) podcast feed    | 500 items (the feed is cut at 500, though the show is older)              | `https://feeds.npr.org/510318/podcast.xml`                                         |
| _The Gist_                       | "has officially surpassed 3,000 episodes" (press release, 18 May 2026)    | https://podnews.net/press-release/the-gist-3000                                    |
| _The Adam Carolla Show_          | "marked its 4000th episode milestone" (18 Sep 2025)                       | https://podnews.net/press-release/carolla-4000                                     |
| BBC News YouTube channel         | about 34K videos                                                          | channel page header, `https://www.youtube.com/@BBCNews` (approximate, as rendered) |
| Linus Tech Tips YouTube channel  | about 8K videos                                                           | `https://www.youtube.com/@LinusTechTips` (approximate)                             |
| WordPress News blog              | 1,127 posts (`X-WP-Total`); the repo's load ended `capped` at 1,000 (#54) | `https://wordpress.org/news/wp-json/wp/v2/posts?per_page=1`                        |
| slowboring.com (Substack)        | more than 1,000; the repo's load ended `capped` (`CONTEXT.md:15`)         | repo manual check                                                                  |

**Feeds usually list only the latest items, while podcasts list all.** WordPress feeds default to the 10 newest posts (`posts_per_rss => 10`, https://github.com/WordPress/wordpress-develop/blob/a28a3a20d0f3c286bf04d225db9a0e52d5be43d2/src/wp-admin/includes/schema.php#L424, set under "Syndication feeds show the most recent", https://wordpress.org/documentation/article/settings-reading-screen/). The Verge's feed listed 10 items and BBC News RSS 32 (counted 2026-12-10). Apple's podcast requirements set no maximum number of episodes (https://podcasters.apple.com/support/823-podcast-requirements), and full-history podcast feeds like the two above are normal. So:

- For **news, blogs, YouTube (15 items in the free feed) and Spotify (first page)**, only the Older Posts load can reach 1,000. After that, polling adds a handful of items per poll.
- For **long-running podcasts**, the first crawl alone can exceed 1,000. That is the case #54 and #77 argued about.
- A capped Source then grows slowly. A daily show adds about 365 Posts a year, so going from 1,000 to 10,000 takes decades. A busy news channel publishing 30 a day adds about 11,000 a year (estimate).

## 5. How other readers handle history and retention

| Product            | Per-feed cap?                                                                                                                                              | Purges old items?                                                                                                                         | Keeps saved items?                                                                | Stops polling?                                                                                                                | Source                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feedly**         | No                                                                                                                                                         | No. Articles older than 30 days are marked read "to compute unread counts in sub-seconds"; "All the articles stay in Feedly indefinitely" | n/a                                                                               | not stated                                                                                                                    | https://help.feedly.com/article/372-do-you-mark-articles-older-than-30-days-as-read                                                                                                                                                                                                                                                                        |
| **Inoreader**      | No                                                                                                                                                         | "Articles do not age out"; kept "from the day Inoreader first saw the feed"; "as long as the feed has readers"                            | yes ("Articles you tagged or saved stay")                                         | not stated                                                                                                                    | https://www.inoreader.com/features/archive                                                                                                                                                                                                                                                                                                                 |
| **NewsBlur**       | Yes, by audience: 500 stories, down to 100 with no premium subscriber, 25 with no active subscriber, halved for slow feeds; 10,000 for Archive subscribers | Yes (`trim_feed`)                                                                                                                         | Saved stories are a separate collection, trimmed only for long-gone free accounts | Yes, when **all readers are away** (inactive more than `SUBSCRIBER_EXPIRE = 7` days), not because of size                     | `apps/rss_feeds/models.py` `story_retention` and `trim_feed`, https://github.com/samuelclay/NewsBlur/blob/1601538179ce66ae146a9789637b16d272b5753a/apps/rss_feeds/models.py#L2503-L2600 ; `trim_old_stories` at `#L2457`; settings https://github.com/samuelclay/NewsBlur/blob/1601538179ce66ae146a9789637b16d272b5753a/newsblur_web/settings.py#L324-L335 |
| **Miniflux**       | No                                                                                                                                                         | Yes, by age: read entries after 60 days, unread after 180, 10,000 per run, every 24 h                                                     | "deletes non-bookmarked, non-shared" entries, so bookmarks are kept               | After 3 parsing errors (`POLLING_PARSING_ERROR_LIMIT`), not because of size                                                   | https://github.com/miniflux/v2/blob/eb216b44d7d8a4ab75ade5860c4e9a5fd3136619/docs/configuration.md (`CLEANUP_ARCHIVE_*`, `POLLING_PARSING_ERROR_LIMIT`)                                                                                                                                                                                                    |
| **FreshRSS**       | Default `keep_max` 200, `keep_min` 50                                                                                                                      | Yes, `keep_period` 3 months, by discovery date; "An article still present in the upstream feed is always kept"                            | `keep_favourites`, `keep_labels` true                                             | Not by size                                                                                                                   | https://github.com/FreshRSS/FreshRSS/blob/a628b5f1ab1f3a2e485ee3756d397626b77a031c/config-user.default.php#L12-L19 ; https://freshrss.github.io/FreshRSS/en/users/05_Configuration.html                                                                                                                                                                    |
| **Tiny Tiny RSS**  | No                                                                                                                                                         | Yes, `PURGE_OLD_DAYS` 60, `PURGE_UNREAD_ARTICLES` true                                                                                    | starred kept: **not verified**                                                    | not checked                                                                                                                   | https://github.com/tt-rss/tt-rss/blob/f79ed3682f7de5af0e83c155df444e543a41db1f/classes/Prefs.php#L69 and `#L94`                                                                                                                                                                                                                                            |
| **Feedbin**        | 400 newest per feed                                                                                                                                        | yes, beyond 400                                                                                                                           | not stated                                                                        | not stated                                                                                                                    | https://feedbin.com/help/storage-limits/                                                                                                                                                                                                                                                                                                                   |
| **The Old Reader** | 300 posts per feed (free), 1,000 (premium)                                                                                                                 | unread kept 2 months / 1 year                                                                                                             | n/a                                                                               | not stated                                                                                                                    | https://theoldreader.uservoice.com/knowledgebase/articles/146276-how-many-posts-per-feed-do-you-store                                                                                                                                                                                                                                                      |
| **Overcast**       | not stated                                                                                                                                                 | not stated                                                                                                                                | n/a                                                                               | Polls by popularity, from minutes to 24 h                                                                                     | https://overcast.fm/podcasterinfo                                                                                                                                                                                                                                                                                                                          |
| **Pocket Casts**   | Per-podcast Auto Archive settings                                                                                                                          | Archives episodes (hides them), does not delete                                                                                           | n/a                                                                               | not stated                                                                                                                    | https://support.pocketcasts.com/knowledge-base/auto-archive-webplayer/ ; "episode limit 1/2/5/10" and "old episodes added late are auto-archived so they don't show as new" come from search summaries of forum posts: **not verified**                                                                                                                    |
| **Apple Podcasts** | not stated                                                                                                                                                 | not stated                                                                                                                                | n/a                                                                               | Users report "stopped updating this show because you haven't listened recently" prompts: forum reports only, **not verified** | Apple Community threads, e.g. https://discussions.apple.com/thread/8322002                                                                                                                                                                                                                                                                                 |

What this shows:

1. Readers that keep everything (Feedly, Inoreader) control **per-user cost** (unread windows, counters), not storage. That matches what our sparse `user_posts` design already does.
2. Readers that trim (NewsBlur, Feedbin, FreshRSS, Miniflux) **always keep saved items**. They also each guard against "a trimmed item comes back as new". Miniflux records a tombstone. FreshRSS never purges an article still in the feed. NewsBlur's code comment says it keeps every story in the current response "so... stories it trimmed aren't re-added as new on every fetch" (`models.py#L2551-L2555`). That is exactly the problem PR #78's floor tries to solve.
3. **No reader stops polling because a feed is big.** Polling stops or slows when nobody is reading (NewsBlur), when the feed keeps failing (Miniflux), or when it is unpopular (Overcast).

## 6. Options for this app

### (a) No cap at all

- **Pros:** complete history; simplest rule; no "capped" notice.
- **Cons:** one huge Source can take over the global history queue for tens of minutes and use a large share of the YouTube quota (section 3). The archived image volume grows without bound for image-heavy blogs. For full-text Sources with 10,000+ Posts, counts and title search slow down linearly (still tens of ms, estimate).

### (b) Cap only the one-time Older Posts load; keep every Post polling finds (the #49 spec, the owner decision of 2026-12-09, the integration branch today)

- **Pros:** the cap does its real job of bounding the load's time, quota and politeness. No Post is ever lost or replayed as new. Readers of a Notify Subscription never miss a real new Post. It matches the Feedly and Inoreader model and ADR 0001. A full podcast feed keeps all its episodes, which is what a listener expects.
- **Cons:** a Source can hold more than 1,000 Posts: a full feed on first crawl (_The Daily_: 3,064), or slow growth over the years. "Up to 1,000" in the UI copy is then only true of the older-Posts load. The cost of a big feed comes from rewriting every listed item on each poll (section 2), and that remains, but no cap option removes it.

### (c) Cap crawl storage too: newest 1,000 per crawl plus a floor (PR #78)

- **Pros:** a Source's first crawl never stores more than 1,000 Posts. The load and the crawl use one rule.
- **Cons** (from PR #78's own review and known gaps):
  - A **late item is silently lost**: an item published with a date before the Source's 1,000th-newest stored Post is never stored.
  - An undated item an earlier crawl left out **can come back as new** (unread, notified) when the feed drops dated items. The floor never holds back undated Posts.
  - When some kept items were stored under another Source first (shared guids), the floor turns off, and a left-out Post can come back as new.
  - In a feed longer than the cap, a new **undated** item is never stored, and a feed with no dates that adds items at its end never stores them.
  - Raising `OLDER_POSTS_CAP` later replays left-out Posts as new.
  - It does **not** bound total Posts. Polling still adds new Posts and nothing is deleted (PR #78's README text). So it only trims the first crawl of rare full feeds, saving about 3–10 MB per such Source (estimate).
  - It does not remove the per-poll rewrite cost either: it still upserts the stored left-out items for corrections.
  - The review suggested a proper fix, "a stored per-Source cut-off", which needs a migration. Other readers use a tombstone (Miniflux) or never drop items still in the feed (FreshRSS, NewsBlur).

### (d) Rolling window: keep the newest N per Source and delete older ones

- **Pros:** truly bounds rows and images per Source. Proven in NewsBlur, Feedbin and FreshRSS.
- **Cons:**
  - It goes against ADR 0001 (Posts are retained, never physically deleted). It needs a new ADR.
  - The plain foreign keys from `user_posts`, `digest_posts` and `notifications` (`schema.ts:329`, `:421`, `:466`) make deletes fail. The window would have to skip any Post with a Favorite, Later, playback position, unread row, Digest entry or Notification, or the design would have to copy saved Posts elsewhere, as NewsBlur does.
  - Deleted items still listed in the feed come back as new unless tombstoned.
  - It undoes the point of #49 (full history on subscribe).
  - Images are shared by content hash across Posts and Sources, so deleting a Post cannot simply delete its images (`docs/deployment.md:100`, `:108`).
  - It saves little at our current sizes (section 2).

### (e) Freeze: stop crawling a Source once it has N Posts

- **Pros:** no further growth.
- **Cons:** **new Posts would never arrive** for that Source. No unread Posts, no Notifications, no Digest entries, ever again, while the Subscription looks normal. It hits exactly the biggest and most active Sources (daily news shows and channels). It saves almost nothing, because a poll that finds nothing is one HTTP request, and our backoff already slows quiet Sources to every 12 hours (`refreshPolicy.ts:14`). We already poll only subscribed Sources (`api/infrastructure/crawl/crawlPlugin.ts:15`). No reader surveyed stops polling because of size. They stop when nobody reads (NewsBlur) or the feed is broken (Miniflux).

### Summary table

| Option                       | Bounds load time and quota | Bounds rows per Source | Risk of losing real new Posts | Risk of old Posts arriving as "new"           | Fits ADR 0001   | Work                                                           |
| ---------------------------- | -------------------------- | ---------------------- | ----------------------------- | --------------------------------------------- | --------------- | -------------------------------------------------------------- |
| (a) No cap                   | no                         | no                     | none                          | none                                          | yes             | none                                                           |
| **(b) Cap the load only**    | **yes**                    | no (slow growth)       | **none**                      | **none**                                      | **yes**         | none (on the branch now)                                       |
| (c) PR #78 crawl cap + floor | yes                        | first crawl only       | some (late or undated items)  | some (undated, shared guids, raising the cap) | yes             | PR open, 3 rounds, open findings; a full fix needs a migration |
| (d) Rolling window           | yes                        | yes                    | low (with tombstones)         | needs tombstones                              | **no**, new ADR | large: foreign keys, saved-item rules, images                  |
| (e) Freeze at N              | yes                        | yes                    | **certain** for that Source   | none                                          | yes             | small, but it breaks the product                               |

## Recommendation

**Keep (b): cap only the one-time Older Posts load, keep every Post that polling finds, delete nothing, and never stop polling because of Post count.** This reverses the 2026-12-10 decision in #77 and goes back to the 2026-12-09 decision in #54. Both are put to the owner here rather than settled by this note.

Reasoning:

1. The cap's real value is bounding the **load**: one Source cannot take over the global, single-file history queue or the YouTube quota (section 3). (b) keeps that.
2. Storage is not the constraint. 1,000 Posts is roughly 1.5–10 MB per Source. List pages do not slow down with Source size. Only counts and title search grow, and only slightly (section 2).
3. (c) trades a few MB on rare Sources for correctness risks in the core promise: every real new Post arrives once, and old Posts never notify. Other readers that do trim need tombstones or "keep what's still in the feed" to stay correct (section 5).
4. (e) silently ends a Subscription's usefulness, and readers never do it for size.

If the owner still wants a bound on rows per Source, prefer, in order:

- Keep (b) and accept full podcast feeds (a 3,000-episode show is about 4–15 MB, estimate).
- Cap only the **first** crawl of a Source and store its cut-off date (or tombstones) per Source, so later crawls compare against the stored cut-off instead of a floor computed from the Posts. This is the "stored per-Source cut-off" that PR #78's round 3 named. It needs a migration.
- A rolling window (d) only together with a new ADR replacing 0001, tombstones, and an exemption for any Post with per-user state, a Digest or a Notification.

Cheaper wins for the real costs, independent of the cap (suggestions, not verified by measurement):

- Make `saveAll` update a row only when a field changed (an `IS DISTINCT FROM` condition in `setWhere`), so a 3,000-item feed stops rewriting 3,000 rows every poll.
- Send `If-None-Match` / `If-Modified-Since` when polling feeds, so unchanged multi-MB feeds cost a 304.
- Watch the MinIO volume (5 GB) rather than Post counts. Images are the likelier storage limit.
- Add a `pg_trgm` index for title search if Sources with tens of thousands of Posts become common.
- Consider NewsBlur's rule for polling: slow down or pause a Source whose subscribers have all been inactive for a while, and resume it when one returns.

## What I could not verify

- How many podcasts or channels have more than 1,000 items (no first-party distribution found; only the Listen Notes average).
- YouTube video counts are read from the rendered channel page and are approximate. No API key was used.
- The Substack archive API is undocumented. Its limits come from the repo's live check (`CONTEXT.md:15`).
- Pocket Casts' episode-limit and late-episode auto-archive behaviour, and Apple Podcasts' "stopped updating" prompt, are known only from forum posts.
- Whether Tiny Tiny RSS keeps starred articles when purging.
- Per-Post sizes for show-notes and full-article Sources (5 KB and 10 KB), and all image sizes other than the one YouTube thumbnail, are estimates. The rewrite churn figure (about 290,000 row versions a day for _The Daily_) is arithmetic, not measured.
