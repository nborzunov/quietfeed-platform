import { createSourceFetch } from "../rss/sourceTransport.js"
import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import { lengthInSeconds } from "../../domain/posts/postLength.js"
import { UnreadableSpotifyShow } from "../../domain/sources/source.js"
import { showIdFromLink } from "../../domain/sources/sourceLink.js"
import { feedText } from "../rss/feedText.js"

export async function fetchSpotifyShow(
    showLink: string,
    fetchPage: typeof fetch = createSourceFetch(),
): Promise<FetchedFeed> {
    const showId = showIdFromLink(showLink)
    if (!showId) throw new UnreadableSpotifyShow()

    let response: Response
    try {
        response = await fetchPage(showLink, {
            headers: {
                accept: "text/html",
            },
            redirect: "follow",
            signal: AbortSignal.timeout(15_000),
        })
    } catch {
        throw new UnreadableSpotifyShow()
    }
    if (!response.ok) throw new UnreadableSpotifyShow()

    const finalLink = response.url.length > 0 ? response.url : showLink
    let hostname: string
    try {
        hostname = new URL(finalLink).hostname
    } catch {
        throw new UnreadableSpotifyShow()
    }
    if (hostname.toLowerCase().replace(/\.$/, "") !== "open.spotify.com")
        throw new UnreadableSpotifyShow()

    const html = await response.text()
    const encoded = html.match(
        /<script[^>]*id="initialState"[^>]*>([^<]+)<\/script>/,
    )
    if (!encoded) throw new UnreadableSpotifyShow()

    let state: unknown
    try {
        const normalized = encoded[1].replace(/-/g, "+").replace(/_/g, "/")
        state = JSON.parse(Buffer.from(normalized, "base64").toString("utf8"))
    } catch {
        throw new UnreadableSpotifyShow()
    }

    return readSpotifyShow(state, showId, new Date(), openGraphImage(html))
}

function readSpotifyShow(
    state: unknown,
    showId: string,
    fetchedAt: Date,
    showImageUrl?: string,
): FetchedFeed {
    const show = spotifyShow(state, showId)
    if (!show) throw new UnreadableSpotifyShow()

    const imageUrl = spotifyImage(show) ?? safeImageUrl(showImageUrl)
    const pages = isRecord(show.pages) ? show.pages : undefined
    const entries = pages && Array.isArray(pages.items) ? pages.items : []
    const items: FetchedFeedItem[] = []
    for (const entry of entries) {
        const item = episode(entry, imageUrl)
        if (item) items.push(item)
    }

    const title = text(show.name)
    return {
        title: title.length > 0 ? title : undefined,
        kind: "podcast",
        ...(imageUrl ? { imageUrl } : {}),
        fetchedAt,
        items,
    }
}

function spotifyShow(
    state: unknown,
    showId: string,
): Record<string, unknown> | undefined {
    if (!isRecord(state)) return undefined
    if (!isRecord(state.entities)) return undefined
    if (!isRecord(state.entities.items)) return undefined
    const show = state.entities.items[`spotify:show:${showId}`]
    if (!isRecord(show)) return undefined
    return show
}

function episode(
    value: unknown,
    fallbackImageUrl?: string,
): FetchedFeedItem | undefined {
    if (
        !isRecord(value) ||
        !isRecord(value.entity) ||
        !isRecord(value.entity.data)
    )
        return undefined
    const data = value.entity.data

    const id = text(data.id)
    const title = text(data.name)
    if (id.length === 0 || title.length === 0) return undefined

    const duration = isRecord(data.duration) ? data.duration : {}
    const lengthSeconds = lengthInSeconds(
        Number(duration.totalMilliseconds) / 1000,
    )
    const release = isRecord(data.releaseDate) ? data.releaseDate : undefined
    const description = text(data.description)
    const imageUrl = spotifyImage(data) ?? safeImageUrl(fallbackImageUrl)
    return {
        id,
        title,
        link: `https://open.spotify.com/episode/${id}`,
        pubDate: text(release?.isoString),
        ...feedText(description),
        ...(imageUrl ? { imageUrl } : {}),
        ...(lengthSeconds ? { lengthSeconds } : {}),
    }
}

function spotifyImage(data: Record<string, unknown>): string | undefined {
    const candidates = [data.coverArt, data.image, data.images]
    for (const candidate of candidates) {
        const entries = Array.isArray(candidate) ? candidate : [candidate]
        for (const entry of entries) {
            if (typeof entry === "string") {
                const imageUrl = safeImageUrl(entry)
                if (imageUrl) return imageUrl
                continue
            }
            if (!isRecord(entry)) continue
            const sources = Array.isArray(entry.sources)
                ? entry.sources
                : [entry]
            for (const source of sources) {
                if (!isRecord(source)) continue
                const imageUrl = safeImageUrl(source.url)
                if (imageUrl) return imageUrl
            }
        }
    }
    return undefined
}

function openGraphImage(html: string): string | undefined {
    const tag = html.match(
        /<meta\b(?=[^>]*\bproperty=["']og:image["'])[^>]*>/i,
    )?.[0]
    const value = tag?.match(/\bcontent=["']([^"']+)["']/i)?.[1]
    return safeImageUrl(value?.replaceAll("&amp;", "&"))
}

function safeImageUrl(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined
    try {
        const url = new URL(value.trim())
        return url.protocol === "https:" ? url.toString() : undefined
    } catch {
        return undefined
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : ""
}
