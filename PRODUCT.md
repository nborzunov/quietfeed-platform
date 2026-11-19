# Media Crawler

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner personally and a broader audience who want to follow chosen media sources deliberately. Specific audience segments and additional user needs remain undecided.

## Product Purpose

A reader for RSS sources, YouTube channels, and Spotify shows that supports mindful consumption without recommendation feeds. Users choose what to follow, inspect unread Posts, and decide what to consume or keep for later.

## Positioning

Deliberate source selection across posts, videos, and podcasts, without recommendation feeds. This is the product's intended position, not a claim of market uniqueness.

## Operating Context

Users sign in with a single-use email code, subscribe to Sources, browse and search their Subscriptions, open Posts, and manage read state and personal collections. The reader supports desktop and mobile web, with light and dark themes. Manual refresh exposes success, errors, and availability; automatic refresh adapts to Source activity.

## Capabilities and Constraints

- A Source is shared by everyone following it. Its Kind is posts, video, or podcast. A Post is one piece of content, including a video or podcast episode. A Subscription is a user following a Source; UserPost holds personal read state.
- Favorite is a personal heart mark, independent of read state. Later is a personal clock collection for intended future consumption. A Post may belong to both. Preserve these names rather than substituting bookmarks, queues, or Read later.
- Opening a Post or marking it read does not remove it from Later; removal is explicit. Favorites and Later survive unsubscribing.
- First subscriptions start existing Posts read. Resubscription preserves prior read states and starts Posts discovered while unsubscribed read.
- Source and Post data are shared; read state and collections belong to each user. Removed domain entities are retained with removal state, as recorded in ADR 0001.
- Title search applies within the current Source, Favorites, or Later view. Sort and filter preferences persist per user in the same browser; search remains local to the view.
- Manual refresh uses a shared server-enforced five-minute cooldown per Source, including failed attempts. Concurrent refreshes coalesce.
- Domain rules belong in domain modules. Client state belongs in state modules or containers, separate from presentation components.
- Pricing, licensing, audience segmentation, and product-specific accessibility requirements are not established. No deployment mapping or deployment runtime timezone has been verified.

## Brand Commitments

The existing name is Media Crawler. Preserve established product terminology. The incumbent visual system is documented separately in DESIGN.md.

## Evidence on Hand

- CONTEXT.md records current working state and the domain glossary; GitHub issues remain the task and acceptance-criteria authority.
- Reader organization and refresh decisions: https://github.com/nborzunov/media-crawler-app/issues/6.
- Retention rationale: docs/adr/0001-retain-removed-domain-entities.md.
- Existing application: packages/web/src/ and packages/api/src/.
- Isolated reader fixtures and interaction contracts: tests/ui/. Generated screenshots are review evidence, not customer evidence.
- No customer testimonials, adoption figures, or market-performance claims have been established; do not fabricate them.

## Product Principles

- Support deliberate consumption through user-chosen Sources without recommendation feeds.
- Keep personal intent distinct from consumption state: Favorite, Later, and read state have independent meanings.
- Preserve personal history and access to saved Posts when Subscriptions change.
- Make refresh outcomes and availability understandable while sharing provider work across users.
