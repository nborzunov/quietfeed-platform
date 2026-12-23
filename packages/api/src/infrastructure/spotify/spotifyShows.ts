import type { FetchedFeed } from "../../application/feeds/feedFetcher.js"
import type {
    MissingKey,
    SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import {
    InvalidSpotifyShow,
    UnreadableSpotifyShow,
} from "../../domain/sources/source.js"
import {
    isSpotifyHost,
    showIdFromLink,
    spotifyShowLink,
} from "../../domain/sources/sourceLink.js"
import { readSource } from "../platforms/readSource.js"
import { SpotifyApiError, type SpotifyApi } from "./spotifyApi.js"
import {
    fetchSpotifyShowFromApi,
    SpotifyOlderPosts,
} from "./spotifyEpisodes.js"
import { fetchSpotifyShow } from "./spotifyShow.js"

export interface SpotifyShowsOptions {
    fetchSource: typeof fetch
    /**
     * The Spotify Web API with the owner's app; without it shows are polled
     * through their web page and load nothing older.
     */
    spotify?: SpotifyApi
}

/** Spotify shows through the Web API, or their web page where it cannot help. */
export class SpotifyShows implements SourcePlatform {
    readonly olderPosts: SpotifyOlderPosts | MissingKey
    readonly #fetchSource: typeof fetch
    readonly #api: SpotifyApi | undefined

    constructor({ fetchSource, spotify }: SpotifyShowsOptions) {
        this.#fetchSource = fetchSource
        this.#api = spotify
        this.olderPosts = spotify
            ? new SpotifyOlderPosts(spotify)
            : {
                  missingKey:
                      "SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not set: Spotify shows do not load older Posts",
              }
    }

    handles(link: URL): boolean {
        return isSpotifyHost(link.hostname)
    }

    owns(rssLink: string): boolean {
        return URL.canParse(rssLink) && showIdFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        const showId = showIdFromLink(link.toString())
        if (!showId) throw new InvalidSpotifyShow()
        return spotifyShowLink(showId)
    }

    latest(rssLink: string): Promise<FetchedFeed> {
        return readSource(
            this.#fetchSource,
            async (fetchSource) =>
                (await this.#fromApi(rssLink)) ??
                (await fetchSpotifyShow(rssLink, fetchSource)),
            UnreadableSpotifyShow,
        )
    }

    /**
     * A show through the Web API when it is configured; undefined to read its
     * web page instead: no credentials, credentials Spotify refuses (a
     * rotated secret), or a show not in the configured market.
     */
    async #fromApi(rssLink: string): Promise<FetchedFeed | undefined> {
        if (!this.#api) return undefined
        try {
            return await fetchSpotifyShowFromApi(rssLink, this.#api)
        } catch (error) {
            if (error instanceof SpotifyApiError && error.credentialsRefused)
                return undefined
            throw error
        }
    }
}
