# RSS and WordPress responses

Responses the RSS older-Posts tests replay (`test/support/rssReplay.ts`), recorded from public sites on 2026-12-08 with `pnpm --filter api exec tsx src/infrastructure/rss/recordResponses.ts`. `recorded.json` maps each request URL to its status, the headers the reader reads (`content-type`, `X-WP-Total`, `X-WP-TotalPages`) and its body file; a 404 keeps no body.

- **WordPress** (WordPress News, `https://wordpress.org/news/feed/`, a blog installed in a folder): the feed, its Atom feed (`/feed/atom/`, ids by link), its `?paged=2`, `?paged=13` (posts whose guid WordPress escapes as `&#038;`) and a `?paged=` past the end (404), and REST API pages 1 and 2 of `/wp-json/wp/v2/posts` (100 per page, `_fields` limited to what a Post needs) and a page past the end (400 `rest_post_invalid_page_number`).
- **A blog that is not WordPress** (the Rust blog's Atom feed, not at a `/feed` path, so no REST API check).
- **A podcast feed listing its whole history** (Cortex, 185 episodes) and its REST API check (404).

To keep the files small, `content:encoded` is dropped and long text (descriptions, summaries, excerpts) is cut to 200 characters; ids, titles, links and dates are as served. Recording again changes the posts: keep the test expectations (counts, the oldest Cortex episode, the page holding escaped guids) in step.
