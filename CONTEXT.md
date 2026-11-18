# Media Crawler

A reader for feeds shared across users.

## Language

**Source**:
A feed shared by every user who follows it. Its address is an RSS link, a YouTube channel, or a Spotify show.
_Avoid_: Feed address, subscription

**Kind**:
What a source carries. A YouTube channel is video. A Spotify show is podcast. An RSS source is posts.
_Avoid_: Type, category, topic

**Post**:
One piece of content from a source. A video and a podcast episode are both posts.
_Avoid_: Item, entry

**Subscription**:
A user following a Source. Existing Posts start read when the user subscribes.

**UserPost**:
A user's read state for a shared Post. Newly discovered Posts start unread for existing subscribers; refreshing a Source preserves existing read states.

**Sign-in challenge**:
A single-use email code with an expiry, resend cooldown, and failed-attempt limit.
