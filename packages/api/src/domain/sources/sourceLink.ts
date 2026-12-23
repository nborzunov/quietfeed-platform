const CHANNEL_ID = /^UC[\w-]{22}$/
const SHOW_ID = /^[A-Za-z0-9]{22}$/

export function youtubeFeedLink(channelId: string): string {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
}

export function spotifyShowLink(showId: string): string {
    return `https://open.spotify.com/show/${showId}`
}

export function isYoutubeHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return (
        host === "youtube.com" ||
        host === "www.youtube.com" ||
        host === "m.youtube.com"
    )
}

export function isSpotifyHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return host === "open.spotify.com"
}

export function channelIdFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isYoutubeHost(url.hostname)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    if (parts[0] === "channel" && parts[1] && CHANNEL_ID.test(parts[1]))
        return parts[1]
    if (parts[0] === "feeds" && parts[1] === "videos.xml") {
        const id = url.searchParams.get("channel_id")
        if (id && CHANNEL_ID.test(id)) return id
    }
    return undefined
}

export function youtubePageLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isYoutubeHost(url.hostname)) return undefined
    if (channelIdFromLink(link)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    const handle = parts[0]?.startsWith("@") && parts[0].length > 1
    const legacy =
        (parts[0] === "c" || parts[0] === "user") && (parts[1]?.length ?? 0) > 0
    if (!handle && !legacy) return undefined

    url.search = ""
    url.hash = ""
    return url.toString()
}

export function showIdFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isSpotifyHost(url.hostname)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    const index = parts.indexOf("show")
    if (index < 0) return undefined
    const id = parts[index + 1]
    if (!id || !SHOW_ID.test(id)) return undefined
    return id
}

export function isBlueskyHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return host === "bsky.app" || host === "www.bsky.app"
}

/** A Bluesky account's Source link, by its permanent id (DID). */
export function blueskyProfileLink(did: string): string {
    return `https://bsky.app/profile/${did}`
}

export function blueskyDidFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isBlueskyHost(url.hostname)) return undefined
    return url.pathname.match(/^\/profile\/(did:[a-z]+:[\w.:%-]+)$/)?.[1]
}

/** A Mastodon account's Source link: its id in its own instance's API. */
export function mastodonAccountLink(origin: string, id: string): string {
    return `${origin}/api/v1/accounts/${id}`
}

export function mastodonAccountFromLink(
    link: string,
): { origin: string; id: string } | undefined {
    const url = new URL(link)
    const id = url.pathname.match(/^\/api\/v1\/accounts\/(\w+)$/)?.[1]
    // Without its own words `lookup` and `search`, which are not ids.
    if (!id || id === "lookup" || id === "search") return undefined
    return { origin: url.origin, id }
}

/** What the rest of the app needs to know about one platform's Sources. */
type PlatformSources = {
    /** Whether a Source link is this platform's; the link always parses. */
    owns(rssLink: string): boolean
    /** Its Posts are Short Posts: text without a title of its own. */
    shortPosts: boolean
    /** The Source's own RSS feed, when the platform has one. */
    ownFeed?(rssLink: string): string
}

/** The platforms whose Sources differ from an RSS feed's in one of these. */
const PLATFORM_SOURCES: readonly PlatformSources[] = [
    {
        owns: (link) => blueskyDidFromLink(link) !== undefined,
        shortPosts: true,
        ownFeed: (link) => `${link}/rss`,
    },
    {
        owns: (link) => mastodonAccountFromLink(link) !== undefined,
        shortPosts: true,
        ownFeed: (link) => {
            const { origin, id } = mastodonAccountFromLink(link)!
            return `${origin}/ap/users/${id}.rss`
        },
    },
]

function platformSources(rssLink: string): PlatformSources | undefined {
    if (!URL.canParse(rssLink)) return undefined
    return PLATFORM_SOURCES.find((platform) => platform.owns(rssLink))
}

/**
 * The feed another reader can open for this Source: the account's own RSS
 * feed when the Source link itself is not one.
 */
export function exportedFeedLink(rssLink: string): string {
    return platformSources(rssLink)?.ownFeed?.(rssLink) ?? rssLink
}

/**
 * Whether a Source carries short social Posts: text without a title of its
 * own, whose title is the start of that text.
 */
export function carriesShortPosts(rssLink: string): boolean {
    return platformSources(rssLink)?.shortPosts ?? false
}
