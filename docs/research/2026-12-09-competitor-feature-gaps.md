# Competitor feature gaps (2026-12-09)

Question: who competes with Media Crawler, and which of their features that we lack should we build first?

Method: our inventory comes from the code on `main` (`24b09c8`), not from the docs. Competitor claims come from the owner's own pages: product pages, help centres, changelogs, pricing pages, and GitHub READMEs and docs. Every claim cites a source from §6 as `[n]`. "Unverified" means no primary page confirmed it. Feedly's marketing and pricing pages (`feedly.com/i/pricing`, `feedly.com/i/pro`) render client-side and returned only "Feedly failed to load" to a fetcher. Feedly claims therefore rely on its help centre and its feature posts, some of which are years old. The age of each source is noted where it matters.

---

## 1. Summary: what to build first

1. **Feed autodiscovery and YouTube playlists** (S). Pasting a website or blog address fails today: only direct feed, YouTube channel and Spotify show links resolve. Miniflux and Feedbin find the feed from the site, and Feedbin, Inoreader and Miniflux follow playlists [9][14][20]. This is the cheapest fix for the first failure a new user meets.
2. **OPML import** (M). We export OPML with Topics but cannot import it, so nobody can switch to us from Feedly, Inoreader, Miniflux, FreshRSS, Feedbin or Readwise. All of those import OPML, and Readwise also imports Pocket and Instapaper exports [7][9][11][17]. It is a hard adoption blocker.
3. **Native podcast playback from RSS enclosures, with speed control** (M). RSS podcasts are stored as Kind `posts` and their audio is ignored, so "podcast" means Spotify only. Miniflux, Feedbin and Inoreader play enclosures with speed control and remember the position [9][14][21]. The playback domain we already have (resume, read at 90%) carries over directly.
4. **Explicit mute rules, including "hide YouTube Shorts"** (M). Feedly mute filters, Inoreader filters and its Shorts switch, Miniflux block/allow rules and FreshRSS auto-read filters all do this [3][12][13][22]. These are rules the reader writes and can see, not a ranking, so they fit "mindful" well. Shorts are the most attention-shaped content a YouTube Source brings.
5. **Full-text search across Posts** (M; backlog #30). Feedbin, Miniflux, NewsBlur (Premium), Readwise and Inoreader search content [9][15][16][17][11]. We search titles in one view only. Postgres full-text search (Miniflux's approach [9]) avoids the Elasticsearch that #30 proposes.
6. **Full-text extraction for truncated feeds** (M). Every self-hosted and paid web reader has it: Feedbin, Miniflux (Readability plus scraper rules), FreshRSS (CSS selector), NewsBlur text view and Inoreader full content [9][10][14][16][11]. Our shared Source model lets us extract once for all readers.
7. **Installable PWA, then web push** (S, then M; backlog #17). Every competitor has native or PWA apps [9][10][14][16][17]. A manifest is small, and the service worker it brings is a prerequisite #17 already needs.
8. **Typography controls and share/send-to** (S each). Feedbin offers typefaces, Miniflux serif or sans, NetNewsWire themes, and everyone has a share menu [9][14][18][23]. These are cheap quality improvements that support long reading.

**Rejected** because they conflict with "no recommendation feeds": algorithmic priority and AI feeds (Feedly AI), trained intelligence classifiers and "related story/site discovery" (NewsBlur), and discovery/trending catalogues. **Deferred**: newsletters-by-email, highlights and annotations, AI summaries and transcripts, text-to-speech, translation, and a Google Reader-compatible API. They fit, but they are large or depend on items above. See §4.

---

## 2. Our current feature inventory (verified in code)

| Area                                | What exists                                                                                         | Evidence                                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Sources: RSS/Atom                   | Direct feed links only; canonicalised; images from media/itunes/enclosure/HTML                      | `packages/api/src/infrastructure/rss/rssFeedFetcher.ts`, `domain/sources/canonicalizeRssLink.ts`                                 |
| Sources: YouTube                    | Channel URL, `@handle`, `/c/`, `/user/` → channel feed; **no playlists, no Shorts detection**       | `domain/sources/sourceLink.ts`, `application/sources/resolveSourceLink.ts`, `infrastructure/rss/youtubeFeed.ts`                  |
| Sources: Spotify                    | `open.spotify.com/show/…` scraped as a podcast Source                                               | `infrastructure/rss/spotifyShow.ts`                                                                                              |
| Podcasts from RSS                   | **Not played**: RSS items are Kind `posts`; enclosure is used only if it is an image                | `rssFeedFetcher.ts` (`kind: "posts"`, `enclosure?.type?.startsWith("image/")`)                                                   |
| Feed autodiscovery                  | **None**: no HTML `<link rel="alternate">` lookup                                                   | `resolveSourceLink.ts` (falls through to `return canonical`)                                                                     |
| Preview before subscribe            | Yes                                                                                                 | `application/feeds/previewFeed.ts`, `POST /feed/preview` in `api/feed.ts`                                                        |
| Subscriptions, shared Sources       | Subscribe/unsubscribe, history retained (ADR 0001)                                                  | `application/subscriptions/*`, `docs/adr/0001-…`                                                                                 |
| Topics                              | Nested folders, organize dialog, drag                                                               | `domain/topics/topicTree.ts`, `web/src/lib/topics/*`, `components/topics/structure-dialog.svelte`                                |
| Post lists                          | Paged, sort, Unread/Kind filters, "N new Posts" bar, Mark all read + Undo                           | `domain/posts/postList.ts`, `web/src/lib/reader/post-list.ts`, `components/new-posts-bar.svelte`, `components/undo-toast.svelte` |
| Search                              | **Title only**, server-side substring within the current view                                       | `domain/posts/postList.ts` (lines ~99–154)                                                                                       |
| Read state, Favorite, Later         | Independent marks; survive unsubscribe                                                              | `application/userPosts/toggleUserPostRead.ts`, `toggleCollection.ts`                                                             |
| Media progress                      | YouTube IFrame + Spotify iFrame APIs; resume; read at 90%; play/seek keys; **no own speed control** | `domain/userPosts/playback.ts`, `web/src/lib/reader/players.ts`, `components/media-player.svelte`                                |
| Reader view                         | Feed HTML sanitised with DOMPurify; open original                                                   | `web/src/lib/reader/html.ts`, `components/post-reader.svelte`                                                                    |
| Keyboard shortcuts                  | ~30 actions, rebindable, `g` sequences, help dialog                                                 | `api/src/domain/shortcuts/shortcutCatalog.ts`, `web/src/lib/shortcuts/*`, `components/shortcuts-tab.svelte`                      |
| Refresh                             | Adaptive interval 15 min → 12 h; manual refresh, 5-min shared cooldown                              | `domain/sources/refreshPolicy.ts`, `application/sources/refreshSource.ts`                                                        |
| Notify + Notifications              | Per-Subscription bell, grouped bursts, in-app feed, Mark all read                                   | `application/notifications/*`, `components/notifications/*`, `routes/notifications`                                              |
| Digests                             | Daily/weekly, time zone, in-app + email, history                                                    | `application/digests/generateDigests.ts`, `routes/digests/*`, `infrastructure/mail/templates/digest.ts`                          |
| Email channel                       | Global mask, per-item choice, RFC 8058 unsubscribe                                                  | `domain/notifications/emailChannel.ts`, `api/unsubscribe.ts`                                                                     |
| Live updates                        | SSE over Redis pub/sub, polling fallback                                                            | `api/events.ts`, `infrastructure/events/redisEventBus.ts`, `web/src/lib/realtime/*`                                              |
| Image archive                       | SSRF-guarded fetch, WebP variants                                                                   | `application/images/*`, `infrastructure/images/guardedImageFetcher.ts`                                                           |
| Account                             | Email-code sign-in; JSON export; **OPML export (no import)**; erase                                 | `api/account.ts`, `api/opml.ts`, `application/accounts/*`, ADR 0002                                                              |
| Appearance                          | Light/dark/system theme; wide layout ≥1440px; **no font/size/width controls**                       | `web/src/lib/reader/theme.svelte.ts`, `routes/settings/settings-view.svelte`                                                     |
| PWA / offline / push                | **None**: no web manifest or service worker in `packages/web`                                       | `find packages/web -name 'manifest*'` → none                                                                                     |
| Sharing / integrations / public API | **None**: no share action, no webhooks; API is the app's private JSON                               | `components/post-actions.svelte`, `api/*.ts` route list                                                                          |

(API paths are relative to `packages/api/src/`, web paths to `packages/web/src/`.)

**GitHub backlog that touches this report** (`gh issue list --state all`, 2026-12-09): #17 Web push (open), #30 full-text search via Elasticsearch (open, no spec), #13 RSSHub integration (open, no spec), #29 onboarding/how-to (open), #49 Full Source history with sub-issues #50, #52–#55, #57, #58 (open, in progress order), and #56 New Source types: Bluesky, Mastodon, Telegram, Reddit, Vimeo, SoundCloud and others (open, specced).

---

## 3. Competitor matrix

✓ = has it · ✗ = doesn't · ◐ = partial / paid tier / via extension or third party · ? = not confirmed on a primary page.
MC = Media Crawler. NNW = NetNewsWire (a client: many features come from the sync service it uses).

| Feature                                | MC                 | Feedly                             | Inoreader                          | NewsBlur                          | Readwise Reader                     | Miniflux                      | FreshRSS                 | Feedbin                          | NNW                   | Reeder                                       |
| -------------------------------------- | ------------------ | ---------------------------------- | ---------------------------------- | --------------------------------- | ----------------------------------- | ----------------------------- | ------------------------ | -------------------------------- | --------------------- | -------------------------------------------- |
| YouTube channels                       | ✓                  | ✓ [4]                              | ◐ Pro [20]                         | ✓ [15]                            | ✓ [17][24]                          | ✓ [9]                         | ◐ ext. [26]              | ✓ [14]                           | ?                     | ? [23]                                       |
| YouTube playlists                      | ✗                  | ?                                  | ◐ Pro [20]                         | ?                                 | ?                                   | ✓ [9]                         | ◐ ext.                   | ✓ [14]                           | ?                     | ?                                            |
| In-app video playback                  | ✓                  | ?                                  | ✓ [21]                             | ?                                 | ✓ [24]                              | ✓ [9]                         | ◐ ext. [26]              | ✓ [14]                           | ?                     | ✓ [23]                                       |
| Podcasts (RSS enclosures) in-app       | ✗ (Spotify only)   | ✓ source type [5]                  | ◐ Pro [20][21]                     | ?                                 | ?                                   | ✓ [9]                         | ◐ via clients [10]       | ✓ [14]                           | ?                     | ✓ [23]                                       |
| Playback speed / resume                | ◐ resume only      | ?                                  | ✓ speed, queue [21]                | n/a                               | ✓ speed [24]                        | ✓ both [9]                    | ?                        | ✓ resume; Airshow speed [14][19] | ?                     | ?                                            |
| Spotify shows                          | ✓                  | ✗?                                 | ✗?                                 | ✗?                                | ✗?                                  | ✗?                            | ✗?                       | ✗?                               | ✗                     | ✗?                                           |
| Feed autodiscovery from site URL       | ✗                  | ?                                  | ?                                  | ?                                 | ?                                   | ✓ [9]                         | ?                        | ✓ [14]                           | ?                     | ?                                            |
| OPML import                            | ✗                  | ✓ [4]                              | ✓ [11]                             | ?                                 | ✓ [17]                              | ✓ [9]                         | ✓ [10]                   | ?                                | ?                     | ◐ paid [23]                                  |
| OPML export                            | ✓                  | ?                                  | ✓ (auto backups Pro) [11]          | ?                                 | ✓ [17]                              | ✓ [9]                         | ✓ [10]                   | ?                                | ?                     | ?                                            |
| Full-text extraction                   | ✗                  | ?                                  | ◐ Pro persistence [11][27]         | ◐ Premium [16]                    | ✓ [17]                              | ✓ Readability + rules [9][22] | ✓ CSS selector [10]      | ✓ [14]                           | ✓ reader view [18]    | ?                                            |
| Mute / filter rules                    | ✗                  | ◐ Pro+ [3]                         | ◐ Pro [12][13]                     | ✓ trainer (see §4) [16]           | ?                                   | ✓ global + per feed [22]      | ✓ auto-read filters [10] | ✓ actions [14]                   | ✗                     | ✓ filter timelines [23]                      |
| Hide YouTube Shorts                    | ✗                  | ✗?                                 | ◐ Pro [25]                         | ?                                 | ?                                   | ◐ via rules [22]              | ◐ ext. [26]              | ?                                | ✗                     | ◐ media-type filter [23]                     |
| Duplicate removal                      | ✗                  | ◐ Pro+ [6]                         | ◐ Pro [12]                         | ◐ clustering, Archive [16]        | ?                                   | ✗?                            | ✗?                       | ✗?                               | ✗                     | ✗?                                           |
| Full-text content search               | ✗ (titles)         | ◐ Pro [6]                          | ✓ [11]                             | ◐ Premium [16]                    | ✓ [17]                              | ✓ Postgres FTS [9]            | ✓ operators [10]         | ✓ syntax [14]                    | ?                     | ?                                            |
| Saved searches                         | ✗                  | ?                                  | ✓ (monitoring feeds) [11]          | ?                                 | ?                                   | ✗?                            | ✓ user queries [10]      | ✓ [14]                           | ?                     | ✓ custom timelines [23]                      |
| Folders / tags                         | ✓ Topics           | ✓                                  | ✓                                  | ✓ saved tags [16]                 | ✓                                   | ✓ categories [9]              | ✓ labels [10]            | ✓ tags [14]                      | ✓                     | ✓ tags [23]                                  |
| Later / read-it-later collection       | ✓                  | ✓ [7]                              | ✓ [27]                             | ✓ saved [16]                      | ✓ core [17]                         | ✓ bookmarks [9]               | ✓ favourites [10]        | ✓ starred                        | ✓                     | ✓ Later tag [23]                             |
| Save arbitrary URL / browser extension | ✗                  | ?                                  | ✓ saved pages [11]                 | ?                                 | ✓ [17]                              | ◐ bookmarklet (subscribe) [9] | ✗?                       | ✓ [19]                           | ✗                     | ✓ share ext. [23]                            |
| Newsletters via email address          | ✗                  | ◐ Pro+ [6]                         | ◐ Pro [20]                         | ✓ [15]                            | ✓ [17]                              | ✗?                            | ✗?                       | ✓ [14]                           | ✗                     | ✗?                                           |
| Reddit / Mastodon / Bluesky / Telegram | ✗ (#56)            | ✓ Reddit [4]                       | ◐ Bluesky, Telegram, FB (Pro) [20] | ?                                 | ✗?                                  | ✗?                            | ◐ ext. [26]              | ✓ Mastodon [19]                  | ✗                     | ◐ Mastodon/Bluesky home timelines, paid [23] |
| Highlights & annotations               | ✗                  | ◐ Pro [6]                          | ◐ notes free / highlights Pro [27] | ✗?                                | ✓ core [17]                         | ✗                             | ✗                        | ✗                                | ✗                     | ✗                                            |
| Share / send-to integrations           | ✗                  | ✓ Zapier, IFTTT [7]                | ✓ many [11][13]                    | ✓ blurblog [16]                   | ✓ Obsidian, Notion… [17]            | ✓ 25+ [9]                     | ✓ many [10]              | ✓ 44 services [14]               | ✓ share sheet [18]    | ✓ shared feeds [23]                          |
| Webhooks / rules actions               | ✗                  | ◐ via Zapier [7]                   | ◐ Pro webhooks [13]                | ✗?                                | ?                                   | ✓ [9]                         | ?                        | ◐ push action [14]               | ✗                     | ✗                                            |
| Public API / third-party clients       | ✗                  | ◐ Enterprise / per-user Pro [6][7] | ◐ Pro [11]                         | ◐ MCP/CLI, Archive [16]           | ✓ API, MCP [17]                     | ✓ REST, Fever, GReader [9]    | ✓ GReader, Fever [10]    | ✓ [14]                           | n/a (client)          | ✗ (iCloud only) [23]                         |
| Native mobile apps / PWA               | ✗ (responsive web) | ✓ [6]                              | ✓ [27]                             | ✓ [15]                            | ✓ [17]                              | ◐ PWA [9]                     | ◐ via clients [10]       | ✓ via clients [14]               | ✓ iOS/Mac [18]        | ✓ iOS/Mac [23]                               |
| Offline reading                        | ✗                  | ?                                  | ◐ Pro [27]                         | ?                                 | ✓ [17]                              | ✗?                            | ◐ clients [10]           | ◐ clients                        | ✓                     | ?                                            |
| Push notifications                     | ✗ (#17)            | ◐ via IFTTT [7]                    | ✓ rules [13]                       | ◐ [15]                            | ?                                   | ◐ ntfy/Apprise [9]            | ✗?                       | ✓ action [14]                    | ?                     | ?                                            |
| Email digests                          | ✓                  | ?                                  | ◐ Pro [11]                         | ◐ daily briefing, Archive [16]    | ◐ Daily Review [17]                 | ✗?                            | ✗?                       | ✗?                               | ✗                     | ✗                                            |
| Keyboard shortcuts                     | ✓ rebindable       | ?                                  | ✓ [27]                             | ?                                 | ✓ [17]                              | ✓ [9]                         | ✓ [10]                   | ✓ [14]                           | ✓ [18]                | ✓ [23]                                       |
| Themes / typography                    | ◐ theme only       | ?                                  | ◐ custom CSS [27]                  | ◐ dark, layouts [15]              | ?                                   | ✓ serif/sans, custom CSS [9]  | ✓ themes [10]            | ✓ typefaces [14]                 | ✓ article themes [18] | ?                                            |
| AI summaries / transcripts             | ✗                  | ◐ AI tiers [6]                     | ◐ Pro transcripts, topics [21]     | ◐ Ask AI, Archive [16]            | ✓ Ghostreader, transcripts [24][28] | ✗                             | ✗                        | ✗                                | ✗                     | ✗                                            |
| Text-to-speech                         | ✗                  | ?                                  | ◐ Pro unlimited [27]               | ◐ read-aloud quotas [16]          | ✓ [17][29]                          | ✗                             | ✗                        | ✗                                | ✗                     | ✗                                            |
| Translation                            | ✗                  | ?                                  | ◐ Pro [27]                         | ?                                 | ?                                   | ✗                             | ◐ ext. [26]              | ✗                                | ✗                     | ✗                                            |
| Algorithmic ranking / discovery        | ✗ (by design)      | ✓ AI feeds [6]                     | ◐                                  | ✓ trainer, related discovery [16] | ✗?                                  | ✗                             | ✗                        | ✗                                | ✗                     | ✗ (no unread counts) [23]                    |

Notes on the matrix:

- "?" marks are real unknowns: the primary page fetched didn't say. "✗?" means the owner's feature list omits the feature, which suggests but doesn't prove it's absent.
- Spotify: no competitor page fetched mentions following Spotify shows. Spotify-exclusive podcasts are a genuine differentiator for us (unverified as unique: we didn't search every product).
- Reeder (new) has no read/unread state and no unread counts [23]. It is the closest in philosophy (a "Later" tag, a unified timeline of posts, videos and podcasts) and the strongest positioning competitor, but it is Apple-only.

---

## 4. Gap analysis

Effort scale for our stack (Fastify + Postgres/Drizzle + BullMQ + SvelteKit; shared Source/Post, per-user UserPost): **S** ≈ under 1 week, a single module plus UI; **M** ≈ 1–3 weeks, crossing domain, infrastructure and UI, with migrations; **L** ≈ more than 3 weeks or new infrastructure.

### 4.1 Feed autodiscovery and YouTube playlists: **S**, fits

- **Competitors**: Miniflux "finds feeds from a site address, including YouTube channels and playlists" [9]; Feedbin follows "channels and playlists" and added keyword feed search in 2025 [14][19]; Inoreader YouTube is Pro, with channels, playlists and subscription sync [20]; Feedly accepts a channel URL or a YouTube OPML [4].
- **How**: fetch the page, read `<link rel="alternate" type="application/rss+xml|atom+xml">`, and fall back to common paths. YouTube playlists use `feeds/videos.xml?playlist_id=`.
- **Ours**: extend `resolveSourceLink` (it already fetches YouTube pages for handles) and reuse the SSRF-guarded fetch policy. If a page offers several feeds, show a picker in `add-source-dialog.svelte`.
- **Fit**: neutral and pure UX. Reduces "This RSS feed could not be read" dead ends. Pairs with #29 onboarding.
- **Dependencies**: none. Coordinate with #54/#55, which detect WordPress and Substack from the feed or host.

### 4.2 OPML import: **M**, fits

- **Competitors**: Miniflux [9], FreshRSS (Subscriptions → Import/export) [10], Inoreader (automatic OPML backups on Pro) [11], Readwise (OPML, plus Instapaper and Pocket files) [17], Reeder (paid only) [23], Feedly (YouTube OPML) [4]. Feedbin's "Fixable Feeds" suggests replacements for broken feeds during OPML import [19].
- **Ours**: we already emit OPML 2.0 with Topics as nested outlines (`api/opml.ts`). Import is the inverse: parse the outlines, map them to Topics (create missing ones), and subscribe each `xmlUrl` through `subscribeToSource`. Run it as a BullMQ job, because hundreds of first-time Sources each need a fetch and the #49 history crawl. Report per-feed failures. First subscriptions start read, which the domain rules already handle.
- **Fit**: strong. It is how a deliberate reader moves their chosen Sources in.
- **Dependencies**: #49 (each new Source triggers a deep crawl, so the queue must throttle); #58 (visible failures). The "Discard unsaved changes" and toast rules apply.

### 4.3 RSS podcast playback with speed and queue: **M**, fits

- **Competitors**: Miniflux plays audio and video "with adjustable speed, remembering where you stopped" and marks entries read when "almost complete" [9], which is exactly our 90% rule. Inoreader has an inline and background player with "speed control, skipping and a queue" (free to follow and listen; transcripts are Pro) [21]. Feedbin lets you "listen right inside Feedbin" and remembers your place, and Airshow adds speed, sleep timer and playlists [14][19]. Readwise uses `,`/`.` for speed on videos [24].
- **Ours**: RSS items with `audio/*` enclosures should be Kind `podcast` with an `<audio>` element. `keepsPlayback`, resume and auto-read already exist (`domain/userPosts/playback.ts`). Add a speed control for audio; YouTube's IFrame API supports `setPlaybackRate`, while Spotify's embed controller exposes no rate in our wrapper (`players.ts`). Kind detection per item affects the Kind filters. A persistent mini-player that keeps playing while browsing is a further M.
- **Fit**: core to the positioning ("posts, videos, and podcasts"). Today, podcasts outside Spotify are second-class.
- **Dependencies**: #53 (Spotify history) is independent. A cross-Post "queue" would collide with the `Later` vocabulary; PRODUCT.md says "Preserve these names rather than substituting … queues". Treat Later, ordered by when it was added, as the queue rather than adding one.

### 4.4 Explicit mute rules and "Hide Shorts": **M**, fits (as explicit rules)

- **Competitors**: Feedly mute filters match keywords, `author:`, `site:` and topics, scoped to folders, lasting 1 day to forever, with a "Show muted articles" view (Pro+ only) [3]. Inoreader filters remove or keep by title, content, author or URL per feed or folder (Pro, 50 filters) [12][13]. Inoreader's Shorts switch works per folder or channel, treats `/shorts/` URLs or ≤62 s as Shorts, and doesn't count against the filter quota [25]. Miniflux uses RE2 block/allow rules on title, URL, content, author, tag and date, globally or per feed [22]. FreshRSS auto-marks read or favourites by search expression [10]. Feedbin actions "automatically star, mark as read, or get a push notification" [14]. Reeder builds custom timelines from keywords, media and feed types [23].
- **Ours**: Sources are shared, so rules must be per-user, applied at read time, never at ingest. Options: (a) a `user_mute_rule` table evaluated in the Post list query and unread counts; or (b) on discovery, write UserPost "muted/read" rows for matching readers (the per-user write path in `newPostNotifications.ts` already fans out). Option (b) keeps counts cheap but conflicts with #50 (store state only when non-default); a muted row would be a non-default state, which is acceptable. Muted Posts must also skip Notify and Digests. For Shorts, the YouTube feed has no duration; detection needs a `HEAD` on `youtube.com/shorts/{id}` at ingest (store `isShort` on the shared Post) or the API from #52.
- **Fit**: good if the rules are visible, user-authored and reversible: "Show muted" plus a count, as Feedly does [3]. Reject learned or "topic model" muting (see §4.13).
- **Dependencies**: #50 (UserPost storage), #52 (YouTube API data may give duration). The ConfirmDialog rule doesn't apply because muting is reversible.

### 4.5 Full-text search across Posts (#30): **M**, fits

- **Competitors**: Miniflux "full-text search powered by PostgreSQL" [9]; FreshRSS operators (`intitle:`, `intext:`, `author:`, dates, regex) [10]; Feedbin field syntax with `type:`, `is:unread`, `media_duration`, and saved searches [14][15]; NewsBlur on Premium, with an Archive tier "searchable forever" [16]; Readwise works offline [17].
- **Ours**: a generated `tsvector` column over title, snippet and content on `posts`, with a GIN index, queried through the existing `postList` filter. Restrict to the reader's Subscriptions and collections. Saved searches come later as a small follow-up (a named filter shown under Topics). Postgres is enough at our scale; Elasticsearch (#30's title) adds an operational service for little gain. This is our recommendation, to confirm with the owner.
- **Fit**: good. Search is pull, not push.
- **Dependencies**: #30 (rescope), #49 (1,000-Post histories make search much more valuable, and the index larger).

### 4.6 Full-text extraction for truncated feeds: **M**, fits

- **Competitors**: Miniflux uses a local Readability parser, CSS scraper rules, and URL and content rewrite rules [9][22]. FreshRSS has a per-feed "Article CSS selector on original website" with a preview, and warns about extra traffic and blocking [10]. Feedbin "can extract the full content … for feeds that only offer partial-content" [14]. NewsBlur's text view is Premium [16]. Inoreader has full content with persistence on Pro [11][27]. NetNewsWire has a reader view [18].
- **Ours**: a per-Source option ("Load full articles") set by any subscriber, extracted once per Post at ingest by a BullMQ job (Readability on a DOM), and stored on the shared Post with the existing DOMPurify path on render. Reuse `guardedImageFetcher`/`addressPolicy` for SSRF. Rate-limit per host. Because Sources are shared, one reader's toggle affects all of them; alternatively extract on demand per Post and cache it on the Post.
- **Fit**: good. Keeps reading in the calm reader instead of ad-heavy sites.
- **Dependencies**: #54 (WordPress full history may already return full content).

### 4.7 PWA install, offline and web push (#17): **S** (manifest + SW shell) → **M** (#17) → **L** (offline)

- **Competitors**: Miniflux is an installable PWA with touch gestures [9]. Others ship native apps: Feedly [6], Inoreader (offline, system player) [27], NewsBlur [15], Readwise (offline) [17], NetNewsWire [18], Reeder [23]. Feedbin and FreshRSS rely on third-party clients via their APIs [10][14].
- **Ours**: `packages/web` has no manifest or service worker. Do the manifest, icons, and a minimal service worker first; #17's acceptance criteria already require the service worker. Offline reading of Later is a separate L, since it needs cached Post bodies and media and queued writes.
- **Fit**: good. Push must stay opt-in per Subscription, as #17 already specifies.
- **Dependencies**: #17.

### 4.8 Typography and reading controls: **S**, fits

- **Competitors**: Feedbin offers "a choice of typefaces", fullscreen, and themes [14]; Miniflux has Sans-Serif or Serif per theme plus custom CSS [9]; NetNewsWire has article themes [18]; Inoreader has custom CSS on Pro [27].
- **Ours**: font family (serif/sans), size and measure in Settings → Appearance, stored like the theme. These must use DESIGN.md tokens; check with design guardrails first.
- **Dependencies**: none.

### 4.9 Share, send-to and webhooks: **S** (share) / **M** (webhooks)

- **Competitors**: Feedbin lists 44 services plus custom URL templates with `${title}`, `${url}` and `${source}` [14]. FreshRSS has a long service list, including clipboard and email [10]. Miniflux has 25+ integrations (Wallabag, Readeck, Linkding, Instapaper, ntfy, Apprise, Matrix, Telegram) plus webhooks [9]. Inoreader rules can trigger webhooks and save to Instapaper, Raindrop, Evernote and OneNote [13]. Feedly uses Zapier and IFTTT [7]. Readwise exports to Obsidian, Notion, Logseq and others [17]. **Pocket shut down on July 8, 2025** [30], so don't build for it.
- **Ours**: (S) "Copy link" and the Web Share API in `post-actions.svelte`, plus Feedbin-style custom URL templates in Settings. (M) An outbound webhook on Favorite, Later or new Post, as a BullMQ job with signing and retries. The email delivery queue is the model.
- **Fit**: good. User-initiated.

### 4.10 Newsletters to an email address: **L**, fits but costly

- **Competitors**: Feedbin gives every account a unique address, now with custom prefixes on `@feedb.in` [14][19]; Feedly on Pro+ via forwarding [6]; Inoreader on Pro, one address per newsletter [20]; NewsBlur [15]; Readwise [17].
- **Ours**: needs inbound mail (MX on a verified domain; production has no custom domain yet, per CONTEXT.md) and a per-user Source, which breaks "a Source is shared by everyone following it". It needs a domain decision (a private Source Kind, or an address per Source shared by subscribers).
- **Fit**: strong for mindful reading (moves newsletters out of the inbox), but blocked on a domain and on infrastructure. Revisit after a custom domain exists.

### 4.11 Save arbitrary URLs to Later / browser extension: **L**, fits with domain change

- **Competitors**: Readwise is built around it [17]; Feedbin's extension can "upload the entire content of the page" [19]; Inoreader has saved web pages [11]; Reeder has a share extension that saves links [23].
- **Ours**: Later holds Posts, and Posts require a Source. This needs either a per-user "saved pages" pseudo-Source or a new entity: an ADR-level decision. It depends on 4.6 extraction.

### 4.12 Highlights and annotations: **M–L**, fits, defer

- Readwise (core, with Markdown export) [17], Inoreader (notes free, highlights Pro, export to Readwise) [11][27], Feedly (Pro) [6]. These support reflective reading, but they need a text-anchoring model and an export path. Do them after extraction and search.

### 4.13 Rejected: algorithmic priority, trained classifiers, discovery

- Feedly AI Feeds "assess article relevance to your chosen topics" and "analyze millions of articles" [6]; NewsBlur's intelligence trainer and "related story and site discovery" [16]; Feedly Discover. These rank or surface content by a model's estimate of interest. That is a recommendation feed by another name and conflicts with PRODUCT.md ("without recommendation feeds"). NewsBlur's per-author/per-tag like/dislike is user-trained and close to explicit mute rules. Take the explicit-rule half (4.4) and not the ranking half.
- Duplicate clustering (Feedly AI, >85% overlap [6]; Inoreader by URL or title [12]) is not algorithmic discovery, but it matters mainly for news-heavy, many-feed users. Low priority for deliberately chosen Sources. A URL-identical dedupe could ride along with 4.4 later.

### 4.14 Deferred: AI summaries, transcripts, TTS, translation

- Inoreader on Pro: transcripts with click-to-seek, "Topics" with timestamps, transcript-to-article [21], TTS and translation (unlimited on Pro) [27]. Readwise: synced YouTube transcripts with highlighting [24], Ghostreader [28] (auto-summaries only for manually saved documents, not Feed items), TTS that needs a connection [29]. NewsBlur: Ask AI and read-aloud quotas [16].
- Transcripts for video and podcast Posts fit "decide what to consume" (skim before committing an hour). Summaries are acceptable if they are on demand per Post, never auto-generated into lists or Digests. All of these need an LLM/ASR provider, cost controls and a privacy review: L. Revisit after the gaps above.

### 4.15 New platforms and an API: already planned or later

- Reddit, Mastodon, Bluesky, Telegram and others are **#56** (specced). Competitors: Feedly Reddit (account-connected, 100 feeds) [4]; Inoreader Bluesky, Telegram and Facebook on Pro [20]; Feedbin Mastodon [19]; Reeder Mastodon and Bluesky home timelines (paid) [23]; FreshRSS via extensions [26]. #13 (RSSHub) overlaps #56 and could serve as #56's "shared tool".
- A Google Reader/Fever-compatible API (Miniflux, FreshRSS [9][10]) would bring native clients such as NetNewsWire, Reeder Classic and others [18], but those clients don't understand our Kinds, playback or Later semantics. L; revisit after the PWA.

---

## 5. Prioritized recommendation

| #   | Feature                                               | Impact                                         | Effort             | Backlog status                            | Depends on                             |
| --- | ----------------------------------------------------- | ---------------------------------------------- | ------------------ | ----------------------------------------- | -------------------------------------- |
| 1   | Feed autodiscovery + YouTube playlists                | High: first-run success                        | S                  | **New**                                   | none                                   |
| 2   | OPML import (Topics preserved, queued)                | High: switching blocker                        | M                  | **New**                                   | #49/#58 throttling and failure display |
| 3   | RSS podcast playback, speed control                   | High: makes "podcast" Kind real beyond Spotify | M                  | **New**                                   | none (playback domain exists)          |
| 4   | Explicit mute rules + Hide Shorts                     | High: mindful control                          | M                  | **New**                                   | #50, #52                               |
| 5   | Full-text search (Postgres FTS), later saved searches | Med-High                                       | M                  | **#30** (rescope away from Elasticsearch) | #49                                    |
| 6   | Full-text extraction (per Source)                     | Medium                                         | M                  | **New**                                   | none; check #54                        |
| 7   | PWA manifest + service worker → web push              | Medium                                         | S → M              | **#17**                                   | none                                   |
| 8   | Typography controls; Copy/Share + custom send-to URLs | Low-Med, cheap                                 | S + S              | **New**                                   | none                                   |
| —   | Newsletters by email                                  | High value, blocked                            | L                  | New                                       | custom domain, Source-model ADR        |
| —   | Save any URL to Later / extension                     | Medium                                         | L                  | New                                       | ADR, #6                                |
| —   | Highlights, transcripts, on-demand summaries, TTS     | Medium                                         | L                  | New                                       | extraction, provider decision          |
| —   | Reddit/Mastodon/Bluesky/Telegram                      | High                                           | L (per-platform S) | **#56** (+ #13)                           | #49 chain                              |
| ✗   | AI priority, trained classifiers, discovery           | n/a                                            | n/a                | Rejected                                  | conflicts with positioning             |

The order puts cheap fixes that unblock adoption first (1, 2), then work that makes the three Kinds equally first-class (3), then the mindful-control and retrieval features that get more valuable once #49 lands deep histories (4, 5). #49's chain is already queued. Items 1, 3 and 8 don't touch its tables and can run in parallel. Item 2 should follow #58, so import failures and caps are visible.

Open questions for the owner:

- Should mute rules mark Posts read (simple counts, an audit trail in UserPost) or hide them at query time?
- For extraction, is a per-Source toggle, which all subscribers share, acceptable?
- Should #30 be rescoped to Postgres FTS?

---

## 6. Sources

All fetched 2026-12-09 unless noted. Dates in brackets are the page's own date where shown.

1. Media Crawler repo: PRODUCT.md, CONTEXT.md, code paths in §2; `gh issue list --repo nborzunov/media-crawler-app --state all` (2026-12-09).
2. Feedly help, "What is the difference between Feedly Free, Pro, Pro+ and Enterprise" [updated 2024-10-07]: https://help.feedly.com/article/140-what-is-the-difference-between-feedly-basic-pro-and-teams
3. Feedly docs, "How can I add/create a Mute Filter?": https://docs.feedly.com/article/109-how-can-i-add-create-a-mute-filter
4. Feedly, follow YouTube channels: https://docs.feedly.com/article/290-how-to-follow-youtube-channels · Reddit: https://docs.feedly.com/docs/reddit · Follow sources: https://docs.feedly.com/article/288-how-to-follow-a-feed-in-your-feedly-account (YouTube article roughly 3.7 years old per search index; verify)
5. Feedly, "The 10 types of sources you can add on Feedly" [2020-08-11, old]: https://feedly.com/new-features/posts/the-10-types-of-sources-you-can-add-on-feedly
6. Feedly Pro page (garbled/JS; via search snippet): https://feedly.com/i/pro · Deduplication: https://docs.feedly.com/article/218-how-does-deduplication-work · Newsletters: https://feedly.com/new-features/posts/get-newsletters-in-feedly · Notes: https://feedly.com/new-features/posts/how-to-add-notes-to-articles-on-feedly. **Feedly plan prices and the YouTube/podcast tier placement could not be verified as current.**
7. Feedly integrations: https://docs.feedly.com/docs/integrations · Zapier triggers: https://docs.feedly.com/article/25-what-are-the-feedly-triggers-and-actions-supported-in-the-feedly-zapier-integration · Push via IFTTT: https://feedly.com/new-features/posts/how-to-set-up-notifications-for-new-articles
8. Miniflux features: https://miniflux.app/features.html · latest release v2.3.6 [2026-11-29] (GitHub API, `miniflux/v2`)
9. FreshRSS README: https://github.com/FreshRSS/FreshRSS · Subscriptions (CSS selector, auto-read, import/export): https://github.com/FreshRSS/FreshRSS/blob/edge/docs/en/users/04_Subscriptions.md · Filter/search syntax & user queries: https://freshrss.github.io/FreshRSS/en/users/10_filter.html · Sharing services: https://github.com/FreshRSS/FreshRSS/blob/edge/docs/en/users/08_sharing_services.md · latest release 1.31.0 [2026-11-23]
10. Inoreader pricing: https://www.inoreader.com/pricing
11. Inoreader filters: https://www.inoreader.com/features/filters · duplicate filters: https://www.inoreader.com/help/pro/filters/what-are-duplicate-filters
12. Inoreader, "Save time with automations" [2026-01-27]: https://www.inoreader.com/blog/2026/01/save-time-with-automations.html
13. Feedbin home: https://feedbin.com/ · pricing: https://feedbin.com/pricing · search syntax: https://feedbin.com/help/search-syntax/ · saved searches: https://feedbin.com/help/saved-searches/ · sharing services: https://feedbin.com/help/sharing-read-it-later-services/
14. NewsBlur README: https://github.com/samuelclay/NewsBlur (repo pushed 2026-12-09)
15. NewsBlur home/pricing: https://newsblur.com/
16. Readwise Reader: https://readwise.io/read
17. NetNewsWire: https://netnewswire.com/ · latest release iOS 7.3.1 [2026-11-22] (GitHub API)
18. Feedbin blog index: https://feedbin.com/blog (Airshow 3.0 [2026-07-13], YouTube Chapters [2025-09-16], browser extension [2025-07-30], feed search [2025-07-29], custom newsletter addresses [2024-04-25], Fixable Feeds [2024-01-15], Airshow 2.0 [2023-06-14]) · extension post: https://feedbin.com/blog/2025/07/30/browser-extension/ · Mastodon: https://feedbin.com/blog/2023/01/05/mastodon-and-microposts/
19. Inoreader, "Follow different sources" [2026-01-27]: https://www.inoreader.com/blog/2026/01/follow-different-sources.html · YouTube feature: https://www.inoreader.com/features/youtube
20. Inoreader podcasts: https://www.inoreader.com/features/podcasts · "Podcast and YouTube video updates" [2025-09-01]: https://www.inoreader.com/blog/2025/09/podcast-and-youtube-video-updates.html
21. Miniflux rules (filter, rewrite, scraper): https://github.com/miniflux/v2/blob/main/docs/rules.md
22. Reeder: https://reederapp.com/ · help (sources, filters, tags, Later, pricing $1/mo or $10/yr, free tier 10 feeds and no OPML import): https://reederapp.com/help/. **YouTube and podcast specifics were not confirmed on a primary page.**
23. Readwise Reader, YouTube videos: https://docs.readwise.io/reader/docs/faqs/videos
24. Inoreader, "Can I hide YouTube Shorts from my folders?": https://www.inoreader.com/help/pro/youtube/can-i-hide-youtube-shorts-from-my-folders
25. FreshRSS extensions list (YouTube, Invidious, Readable, Reddit, translation): https://github.com/FreshRSS/Extensions
26. Inoreader, "Consume content your way" [2026-01-27]: https://www.inoreader.com/blog/2026/01/consume-content-your-way.html
27. Readwise Ghostreader: https://docs.readwise.io/reader/docs/faqs/ghostreader · changelog (entries to 2026-10): https://docs.readwise.io/changelog
28. Readwise TTS: https://docs.readwise.io/reader/docs/faqs/text-to-speech
29. Mozilla, "Pocket is saying goodbye": https://support.mozilla.org/en-US/kb/future-of-pocket (shutdown 2025-07-08; the direct page failed to render for the fetcher, so the date comes from Mozilla's localized KB pages and blog via search: https://blog.mozilla.org/en/mozilla/building-whats-next/)

**Could not verify as current:** Feedly plan prices and tier placement (marketing pages don't render for fetchers; help article dated 2024-10-07); Feedly YouTube/podcast handling beyond its 2020 post and older help pages; Reeder's YouTube and podcast playback specifics; NetNewsWire's own feature list beyond its home page (most of its features depend on the sync service); Readwise podcast support.
