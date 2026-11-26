import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import {
    channelIdFromLink,
    isSpotifyHost,
    isYoutubeHost,
    showIdFromLink,
    spotifyShowLink,
    youtubeFeedLink,
    youtubePageLink,
} from "../../domain/sources/sourceLink.js"
import {
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    UnreadableYouTubeChannel,
} from "../../domain/sources/source.js"

export interface SourceLinkResolver {
    resolve(rawRssLink: string): Promise<string>
}

const CHANNEL_FEED = /feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/

export async function resolveSourceLink(
    rawRssLink: string,
    fetchPage?: typeof fetch,
    trustedHosts?: TrustedFeedHosts,
): Promise<string> {
    const canonical = canonicalizeRssLink(rawRssLink, trustedHosts)
    const channelId = channelIdFromLink(canonical)
    if (channelId) return youtubeFeedLink(channelId)

    const page = youtubePageLink(canonical)
    if (page) {
        if (!fetchPage) throw new UnreadableYouTubeChannel()
        const id = await readYoutubeChannelId(page, fetchPage)
        return youtubeFeedLink(id)
    }

    const url = new URL(canonical)
    if (isYoutubeHost(url.hostname)) throw new InvalidYouTubeChannel()

    const showId = showIdFromLink(canonical)
    if (showId) return spotifyShowLink(showId)
    if (isSpotifyHost(url.hostname)) throw new InvalidSpotifyShow()

    return canonical
}

async function readYoutubeChannelId(
    pageLink: string,
    fetchPage: typeof fetch,
): Promise<string> {
    let response: Response
    try {
        response = await fetchPage(pageLink, {
            headers: {
                accept: "text/html",
                "user-agent": "Mozilla/5.0",
            },
            redirect: "follow",
            signal: AbortSignal.timeout(15_000),
        })
    } catch {
        throw new UnreadableYouTubeChannel()
    }
    if (!response.ok) throw new UnreadableYouTubeChannel()

    const finalLink = response.url.length > 0 ? response.url : pageLink
    let hostname: string
    try {
        hostname = new URL(finalLink).hostname
    } catch {
        throw new UnreadableYouTubeChannel()
    }
    if (!isYoutubeHost(hostname)) throw new UnreadableYouTubeChannel()

    const html = await response.text()
    const match = html.match(CHANNEL_FEED)
    if (!match) throw new UnreadableYouTubeChannel()
    return match[1]
}
