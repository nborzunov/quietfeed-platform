/** How the ids start that the platforms' adapters give their Posts. */
const PLATFORM_IDS = [
    "at://",
    "bandcamp:",
    "soundcloud:",
    "telegram:",
    "twitch:",
    "vimeo:",
]

/**
 * The id of an RSS feed's Post. Post ids are shared by all Sources, and a feed
 * chooses its own: one that looks like a platform's belongs to the feed, so
 * that it can't take the place of the platform's Post.
 */
export function feedPostId(id: string, rssLink: string): string {
    return PLATFORM_IDS.some((start) => id.startsWith(start))
        ? `${rssLink}#${id}`
        : id
}
