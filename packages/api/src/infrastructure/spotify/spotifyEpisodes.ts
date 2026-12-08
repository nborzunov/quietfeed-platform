import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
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
    const show = await api.show(showId)
    if (!show) return undefined
    const page = await api.episodes(showId, 0)
    const imageUrl = largestImage(show.images)
    const title = show.name?.trim() ?? ""
    const fetchedAt = now()
    return {
        ...(title.length > 0 ? { title } : {}),
        kind: "podcast",
        ...(imageUrl ? { imageUrl } : {}),
        fetchedAt,
        items: episodeItems(page, fetchedAt, imageUrl),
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
    readonly #showImages = new Map<string, string | undefined>()

    constructor(
        private readonly api: SpotifyApi,
        private readonly now: () => Date = () => new Date(),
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
        const withoutArtwork = (page.items ?? []).some(
            (episode) => episode && !largestImage(episode.images),
        )
        const showImage = withoutArtwork
            ? await this.#showImage(showId, options.signal)
            : undefined
        const items = episodeItems(page, this.now(), showImage)
        const read = page.items?.length ?? 0
        return {
            items,
            ...(page.next && read > 0 ? { next: String(offset + read) } : {}),
        }
    }

    async #showImage(
        showId: string,
        signal: AbortSignal | undefined,
    ): Promise<string | undefined> {
        if (this.#showImages.has(showId)) return this.#showImages.get(showId)
        const show = await this.api.show(showId, signal)
        const imageUrl = largestImage(show?.images)
        // A handful of entries: one per show that has loaded older Posts.
        this.#showImages.set(showId, imageUrl)
        return imageUrl
    }
}

function parseOffset(cursor: string): number {
    if (!/^\d{1,9}$/.test(cursor)) throw new InvalidOlderPostsCursor()
    return Number(cursor)
}

function episodeItems(
    page: SpotifyEpisodePage | undefined,
    now: Date,
    showImageUrl?: string,
): FetchedFeedItem[] {
    return (page?.items ?? []).flatMap((episode) =>
        episode ? toItem(episode, now, showImageUrl) : [],
    )
}

/** Fields as the show's web page gave them: id, link, plain description, artwork. */
function toItem(
    episode: SpotifyEpisode,
    now: Date,
    showImageUrl?: string,
): FetchedFeedItem[] {
    const id = episode.id ?? ""
    const title = episode.name?.trim() ?? ""
    const pubDate = releaseDate(episode.release_date, now)
    if (!EPISODE_ID.test(id) || title.length === 0 || !pubDate) return []
    const imageUrl = largestImage(episode.images) ?? showImageUrl
    return [
        {
            id,
            title,
            link: `https://open.spotify.com/episode/${id}`,
            pubDate,
            ...feedText(episode.description ?? ""),
            ...(imageUrl ? { imageUrl } : {}),
        },
    ]
}

/**
 * The API gives a release date without a time (`2026-10-09`, or `2026-10`
 * and `2026` by its precision). It becomes noon UTC of that day (the first
 * of the month or year), so the date reads the same from UTC-11 to UTC+11,
 * and never later than `now`: an episode released today is not dated after
 * the poll that found it, nor before a load that started this morning.
 */
function releaseDate(value: string | undefined, now: Date): string | undefined {
    const match = value?.trim().match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/)
    if (!match) return undefined
    const [, year, month = "01", day = "01"] = match
    const date = new Date(`${year}-${month}-${day}T12:00:00.000Z`)
    if (Number.isNaN(date.getTime())) return undefined
    return new Date(Math.min(date.getTime(), now.getTime())).toISOString()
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
