import { isBlueskyHost } from "../sources/sourceLink.js"

/** How the ids start that the platforms' adapters give their Posts. */
const PLATFORM_IDS = [
    "at://",
    "bandcamp:",
    "soundcloud:",
    "telegram:",
    "twitch:",
    "vimeo:",
    "youtube:",
]

/**
 * A video's id in a playlist's Source. Its channel's Source lists the same
 * video under the plain id, and a Post belongs to one Source.
 */
export function playlistPostId(playlistId: string, videoId: string): string {
    return `youtube:${playlistId}/${videoId}`
}

/**
 * The id of an RSS feed's Post. Post ids are shared by all Sources, and a feed
 * chooses its own: one that looks like a platform's belongs to the feed, so
 * that it can't take the place of the platform's Post.
 */
export function feedPostId(id: string, rssLink: string): string {
    // As a Post keeps it.
    const own = id.trim()
    const start = PLATFORM_IDS.find((start) => own.startsWith(start))
    if (!start) return own
    // Bluesky gives its accounts RSS feeds too, with the same ids.
    if (start === "at://" && isBlueskyHost(new URL(rssLink).hostname))
        return own
    return `${rssLink}#${own}`
}
