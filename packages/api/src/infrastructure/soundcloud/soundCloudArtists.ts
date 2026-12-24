import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    isSoundCloudHost,
    soundCloudArtistFromLink,
    soundCloudArtistLink,
} from "../../domain/sources/sourceLink.js"
import { mediaPost } from "../platforms/mediaPost.js"
import {
    readJson,
    readPageHtml,
    sharedAnswer,
    UnreadableAnswer,
} from "../platforms/readAnswer.js"

const API = "https://api-v2.soundcloud.com"
/** A small page of the site: any of them names the site's client id. */
const ANY_PAGE = "https://soundcloud.com/discover"
/** SoundCloud's own account: refused as well, it is us SoundCloud refuses. */
const ANY_ARTIST = `${API}/users/193/tracks?limit=1`
/** The most it gives; it leaves hidden tracks out, so pages hold fewer. */
const PAGE_SIZE = 200
/** Where the next page starts, as SoundCloud writes it: a date and a track. */
const OFFSET = /^[\w.:,+-]{1,200}$/

type Artist = { id?: number; username?: string; avatar_url?: string }
type Track = {
    id?: number
    title?: string
    permalink_url?: string
    display_date?: string
    created_at?: string
    description?: string | null
    artwork_url?: string | null
}
type Tracks = { collection?: Track[]; next_href?: string | null }

/**
 * SoundCloud artists through the JSON its own site reads. That needs the
 * public client id every page of the site carries, but no key of ours.
 * Artists' RSS feeds hold only tracks they chose for podcasts.
 */
export class SoundCloudArtists implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this
    #clientId?: Promise<string>

    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        return isSoundCloudHost(link.hostname) || this.owns(link.toString())
    }

    owns(rssLink: string): boolean {
        return soundCloudArtistFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        if (this.owns(link.toString())) return link.toString()
        const page = new URL(link.pathname, link)
        page.hostname = page.hostname.replace(/^(?:www|m)\./, "")
        let data
        try {
            data = pageData(await readPageHtml(this.fetchSource, page))
        } catch (error) {
            if (error instanceof SourceUnavailable && error.removed)
                throw new UnreadableProfile()
            throw error
        }
        // A track's or a playlist's page names its artist too.
        const artist = data.get("user") as Artist | undefined
        if (!artist?.id || data.has("sound") || data.has("playlist"))
            throw new InvalidProfileLink()
        return soundCloudArtistLink(String(artist.id))
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const id = soundCloudArtistFromLink(rssLink)
        if (!id) throw new InvalidProfileLink()
        const [artist, tracks] = await Promise.all([
            this.#read<Artist>(new URL(`${API}/users/${id}`)),
            this.#tracks(id),
        ])
        const title = artist?.username?.trim()
        const imageUrl = largePicture(artist?.avatar_url)
        return {
            ...(title ? { title } : {}),
            kind: "podcast",
            ...(imageUrl ? { imageUrl } : {}),
            fetchedAt: new Date(),
            items: tracks.items,
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined && !OFFSET.test(cursor))
            throw new InvalidOlderPostsCursor()
        const id = soundCloudArtistFromLink(rssLink)
        if (!id) return { items: [] }
        return this.#tracks(id, cursor, options.signal)
    }

    async #tracks(
        artistId: string,
        offset?: string,
        signal?: AbortSignal,
    ): Promise<OlderPostsPage> {
        const url = new URL(`${API}/users/${artistId}/tracks`)
        url.searchParams.set("limit", String(PAGE_SIZE))
        url.searchParams.set("linked_partitioning", "1")
        if (offset) url.searchParams.set("offset", offset)
        const page = await this.#read<Tracks>(url, signal)
        if (!Array.isArray(page?.collection)) throw new UnreadableAnswer()
        const next =
            page.next_href && URL.canParse(page.next_href)
                ? new URL(page.next_href).searchParams.get("offset")
                : null
        return {
            items: page.collection.flatMap(trackPost),
            // A page that ends where it was asked to start would never end.
            ...(next && next !== offset && OFFSET.test(next) ? { next } : {}),
        }
    }

    /** One answer; a client id SoundCloud retired is replaced once. */
    async #read<T>(url: URL, signal?: AbortSignal): Promise<T> {
        const asked = this.#clientId ?? this.#findClientId()
        try {
            return await this.#readWith<T>(url, await asked, signal)
        } catch (error) {
            if (!refused(error)) throw error
            // Another read may have replaced it already.
            if (this.#clientId === asked) this.#clientId = undefined
            const fresh = this.#clientId ?? this.#findClientId()
            const clientId = await fresh
            try {
                return await this.#readWith<T>(url, clientId, signal)
            } catch (error) {
                // Refused again: does SoundCloud refuse us, or this artist?
                if (refused(error))
                    await sharedAnswer(
                        this.#readWith(new URL(ANY_ARTIST), clientId, signal),
                    )
                throw error
            }
        }
    }

    #readWith<T>(url: URL, clientId: string, signal?: AbortSignal): Promise<T> {
        const address = new URL(url)
        address.searchParams.set("client_id", clientId)
        return readJson<T>(this.fetchSource, address, signal)
    }

    #findClientId(): Promise<string> {
        const id = readPageHtml(this.fetchSource, new URL(ANY_PAGE)).then(
            (page) => {
                const client = pageData(page).get("apiClient")
                const { id } = (client ?? {}) as { id?: unknown }
                if (typeof id !== "string" || !id) throw new UnreadableAnswer()
                return id
            },
        )
        const found = sharedAnswer(id)
        this.#clientId = found
        found.catch(() => {
            if (this.#clientId === found) this.#clientId = undefined
        })
        return found
    }
}

function refused(error: unknown): boolean {
    return (
        error instanceof SourceUnavailable &&
        (error.status === 401 || error.status === 403)
    )
}

/** What a page of the site is built from, by name. */
function pageData(page: string): Map<string, unknown> {
    const json = page.match(/__sc_hydration = (\[.*?\]);<\/script>/s)?.[1]
    if (!json) throw new UnreadableAnswer()
    try {
        const parts = JSON.parse(json) as {
            hydratable: string
            data: unknown
        }[]
        return new Map(parts.map((part) => [part.hydratable, part.data]))
    } catch {
        throw new UnreadableAnswer()
    }
}

function trackPost(track: Track): FetchedFeedItem[] {
    if (!track?.id) return []
    const date = track.display_date ?? track.created_at
    return mediaPost({
        id: `soundcloud:${track.id}`,
        title: track.title,
        link: track.permalink_url,
        publishedAt: date ? new Date(date) : undefined,
        description: track.description,
        imageUrl: largePicture(track.artwork_url),
    })
}

/** SoundCloud names a 100-pixel picture; the same one exists larger. */
function largePicture(url: string | null | undefined): string | undefined {
    return url?.replace(/-large(\.\w+)$/, "-t500x500$1")
}
