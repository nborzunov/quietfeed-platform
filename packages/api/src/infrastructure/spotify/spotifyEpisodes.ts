import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import { lengthInSeconds } from "../../domain/posts/postLength.js"
import { UnreadableSpotifyShow } from "../../domain/sources/source.js"
import { showIdFromLink } from "../../domain/sources/sourceLink.js"
import { feedText } from "../rss/feedText.js"
import type {
    SpotifyApi,
    SpotifyEpisode,
    SpotifyEpisodePage,
    SpotifyImage,
} from "./spotifyApi.js"

const EPISODE_ID = /^[A-Za-z0-9]{22}$/
const SHOW_IMAGE_TTL_MS = 3_600_000

/**
 * Polls a Spotify show through the Web API: its name and artwork, and the
 * first page of the same episodes endpoint older Posts page through, so both
 * give every episode the id the show's web page gave it. Undefined when the
 * API has no such show in the market: the caller reads the web page, which
 * knows no market and says whether the show is really gone.
 */
export async function fetchSpotifyShowFromApi(
    showLink: string,
    api: SpotifyApi,
    now: () => Date = () => new Date(),
): Promise<FetchedFeed | undefined> {
    const showId = showIdFromLink(showLink)
    if (!showId) throw new UnreadableSpotifyShow()
    const [show, page] = await Promise.all([
        api.show(showId),
        api.episodes(showId, 0),
    ])
    if (!show) return undefined
    const imageUrl = largestImage(show.images)
    const title = show.name?.trim() ?? ""
    return {
        ...(title.length > 0 ? { title } : {}),
        kind: "podcast",
        ...(imageUrl ? { imageUrl } : {}),
        fetchedAt: now(),
        items: episodeItems(page, imageUrl),
    }
}

/**
 * A Spotify show's older episodes through the Web API's show episodes
 * endpoint, 50 per page, newest first; the cursor is the next page's
 * `offset`. An episode without artwork gets the show's, as polling gives
 * it. A show Spotify no longer has (or not in the market) reads as a last,
 * empty page.
 */
export class SpotifyOlderPosts implements OlderPostsReader {
    /** One entry per Spotify Source with older episodes lacking artwork. */
    readonly #showImages = new Map<
        string,
        { url: string | undefined; until: number }
    >()

    constructor(
        private readonly api: SpotifyApi,
        private readonly now: () => number = Date.now,
    ) {}

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        const offset = cursor === undefined ? 0 : parseOffset(cursor)
        const showId = showIdFromLink(rssLink)
        if (!showId) return { items: [] }
        const page = await this.api.episodes(showId, offset, options.signal)
        if (!page) return { items: [] }
        let showImage: string | undefined
        if (
            (page.items ?? []).some(
                (episode) => episode && !largestImage(episode.images),
            )
        )
            showImage = await this.#showImage(showId, options.signal)
        const read = page.items?.length ?? 0
        return {
            items: episodeItems(page, showImage),
            ...(page.next && read > 0 ? { next: String(offset + read) } : {}),
        }
    }

    /**
     * The show's artwork, read once an hour per show. A failure fails the
     * page, so its job retries: older Posts are stored once and never get
     * artwork later.
     */
    async #showImage(
        showId: string,
        signal: AbortSignal | undefined,
    ): Promise<string | undefined> {
        const cached = this.#showImages.get(showId)
        if (cached && cached.until > this.now()) return cached.url
        const url = largestImage((await this.api.show(showId, signal))?.images)
        // A show without artwork is remembered too, so it is not asked again.
        this.#showImages.set(showId, {
            url,
            until: this.now() + SHOW_IMAGE_TTL_MS,
        })
        return url
    }
}

function parseOffset(cursor: string): number {
    if (!/^\d{1,9}$/.test(cursor)) throw new InvalidOlderPostsCursor()
    return Number(cursor)
}

function episodeItems(
    page: SpotifyEpisodePage | undefined,
    showImageUrl?: string,
): FetchedFeedItem[] {
    return (page?.items ?? []).flatMap((episode) =>
        episode ? toItem(episode, showImageUrl) : [],
    )
}

/** Fields as the show's web page gave them: id, link, plain description, artwork. */
function toItem(
    episode: SpotifyEpisode,
    showImageUrl?: string,
): FetchedFeedItem[] {
    const id = episode.id ?? ""
    const title = episode.name?.trim() ?? ""
    const pubDate = releaseDate(episode.release_date)
    if (!EPISODE_ID.test(id) || title.length === 0 || !pubDate) return []
    const imageUrl = largestImage(episode.images) ?? showImageUrl
    const lengthSeconds = lengthInSeconds((episode.duration_ms ?? 0) / 1000)
    return [
        {
            id,
            title,
            link: `https://open.spotify.com/episode/${id}`,
            pubDate,
            ...feedText(episode.description ?? ""),
            ...(imageUrl ? { imageUrl } : {}),
            ...(lengthSeconds ? { lengthSeconds } : {}),
        },
    ]
}

/**
 * The API gives a release date without a time (`2026-10-09`, or `2026-10`
 * and `2026` by its precision). It becomes noon UTC of that day (the first
 * of the month or year), so the date reads the same from UTC-11 to UTC+11
 * and never changes between reads (a poll's upsert would move it). An
 * episode polled the morning of its release is dated a few hours ahead. An
 * episode released on the day a load starts is dated after a load started
 * that morning, and left to polling.
 */
function releaseDate(value: string | undefined): string | undefined {
    const match = value?.trim().match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/)
    if (!match) return undefined
    const [, year, month = "01", day = "01"] = match
    const date = new Date(`${year}-${month}-${day}T12:00:00.000Z`)
    if (Number.isNaN(date.getTime())) return undefined
    return date.toISOString()
}

/** Spotify lists images widest first; the first https one. */
function largestImage(images: SpotifyImage[] | undefined): string | undefined {
    for (const image of images ?? []) {
        if (typeof image?.url !== "string") continue
        try {
            const url = new URL(image.url.trim())
            if (url.protocol === "https:") return url.toString()
        } catch {
            // Skip malformed artwork.
        }
    }
    return undefined
}
