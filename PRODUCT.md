# Media Crawler

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner personally and a broader audience who want to follow chosen media sources deliberately. Specific audience segments and additional user needs remain undecided.

## Product Purpose

A reader for RSS sources, YouTube channels, Spotify shows, and Bluesky and Mastodon accounts that supports mindful consumption without recommendation feeds. Users choose what to follow, inspect unread Posts, and decide what to consume or keep for later.

## Positioning

Deliberate source selection across posts, videos, and podcasts, without recommendation feeds. This is the product's intended position, not a claim of market uniqueness.

## Operating Context

Users sign in with a single-use email code, subscribe to Sources, browse their Subscriptions, search every Post they follow or saved, open Posts, and manage read state and personal collections. The reader supports desktop and mobile web, with light and dark themes. Manual refresh exposes success, errors, and availability; automatic refresh adapts to Source activity. Readers can opt Subscriptions into Notify, receive scheduled Digests, and follow an in-app Notification feed; the reader stays live across tabs, devices and other readers' refreshes.

## Capabilities and Constraints

- A Source is shared by everyone following it. Its Kind is posts, video, or podcast. A Post is one piece of content, including a video or podcast episode. A Subscription is a user following a Source; UserPost holds personal read state.
- Favorite is a personal heart mark, independent of read state. Later is a personal clock collection for intended future consumption. A Post may belong to both. Preserve these names rather than substituting bookmarks, queues, or Read later.
- Opening a Post or marking it read does not remove it from Later; removal is explicit. Favorites and Later survive unsubscribing.
- First subscriptions start existing Posts read. Resubscription preserves prior read states and starts Posts discovered while unsubscribed read.
- Source and Post data are shared; read state and collections belong to each user. Removed domain entities are retained with removal state, as recorded in ADR 0001.
- Global search finds any Post the reader may see by its title or text: read and unread Posts of active Subscriptions, plus Favorites and Later from any Source. It opens over any page and has its own page with Kind, Source and order. Each reader can limit it to titles (Search inside Posts). It is shown only where the owner has switched it on, and the rest of the reader works when it is down.
- The box above a list filters that list by title. Sort and filter preferences persist per user in the same browser; the typed text stays local to the view.
- Manual refresh uses a shared server-enforced five-minute cooldown per Source, including failed attempts. Concurrent refreshes coalesce.
- Notify is an off-by-default property of a Subscription (a bell), kept across unsubscribe and resubscribe. Only Posts that start unread notify: subscribing and resubscription gaps never do. One Notification per Post; more than three new Posts from one Source in one crawl become one grouped Notification on every channel, which opens that Source filtered to unread. Clicking a Notification, or opening its Post, reads it; grouped ones are read only by clicking. Notifications are kept forever and paginated, with Mark all read.
- A Digest is a fixed list of Posts covering one daily or weekly period: off by default, weekly on Friday, 12:00 in the reader's time zone (General settings, browser-detected). It holds every Post discovered while subscribed since the previous Digest, read or unread; empty periods produce nothing. Read, Favorite and Later show current state. Digests are delivered in-app (always) and by email (optional), have a page grouped by Source and a history kept forever.
- Channels: in-app always; Email is global and per item. The global Email switch masks without erasing: per-item Email choices are disabled but kept, and return when Email is back. Turning Notify on preselects the enabled global channels. "Turn off all Subscription notifications" confirms with a count, leaves Digests alone and has no undo. Every email has a signed, single-purpose unsubscribe link (page and RFC 8058 one-click) and "Manage notifications".
- Badges show 99+ with the exact count in a tooltip. The Subscriptions badge is the total unread across active Subscriptions, also on the mobile bar.
- Live updates (server-sent events over Redis pub/sub) carry new Notifications, unread counts, Source refresh status (including other readers' refreshes), new Posts as an "N new Posts" bar (never inserted while reading) and read/Favorite/Later across tabs and devices. When the stream is down the reader polls every 60 s and on focus.
- Post images are archived permanently at ingest (SSRF-guarded fetch, WebP variants, content-hash URLs); the fallback chain is Post image, Source image, Kind icon.
- The API runs as two or more instances behind a proxy with Redis (schedulers that run once across instances, queues with retries and dead-letter, rate limits, pub/sub). Redis down: reading works, sign-in fails closed, live updates fall back to polling, jobs resume and missed email deliveries are reconciled. Web push is out of scope (issue #17).
- Domain rules belong in domain modules. Client state belongs in state modules or containers, separate from presentation components.
- Pricing, licensing, audience segmentation, and product-specific accessibility requirements are not established. No deployment mapping or deployment runtime timezone has been verified.

## Brand Commitments

The existing name is Media Crawler. Preserve established product terminology. The incumbent visual system is documented separately in DESIGN.md.

## Evidence on Hand

- CONTEXT.md records current working state and the domain glossary; GitHub issues remain the task and acceptance-criteria authority.
- Reader organization and refresh decisions: https://github.com/nborzunov/media-crawler-app/issues/6.
- Digests, Notifications and their infrastructure: https://github.com/nborzunov/media-crawler-app/issues/16 (owner decisions of 2026-11-23) and its sub-issues #18–#28.
- Retention rationale: docs/adr/0001-retain-removed-domain-entities.md.
- Existing application: packages/web/src/ and packages/api/src/.
- Isolated reader fixtures and interaction contracts: tests/ui/. Generated screenshots are review evidence, not customer evidence.
- No customer testimonials, adoption figures, or market-performance claims have been established; do not fabricate them.

## Product Principles

- Support deliberate consumption through user-chosen Sources without recommendation feeds.
- Keep personal intent distinct from consumption state: Favorite, Later, and read state have independent meanings.
- Preserve personal history and access to saved Posts when Subscriptions change.
- Make refresh outcomes and availability understandable while sharing provider work across users.
- Interrupt deliberately: notifications are opt-in per Subscription, grouped when busy, and never reshuffle what someone is reading.
