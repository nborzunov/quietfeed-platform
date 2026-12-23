import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    resolveSourceLink,
    type SourceLinkResolver,
} from "../../application/sources/resolveSourceLink.js"
import { createSourceFetch } from "./sourceTransport.js"
import {
    canonicalizeRssLink,
    NO_TRUSTED_FEED_HOSTS,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import type {
    FeedFetcher,
    FeedFetchOptions,
    FetchedFeed,
} from "../../application/feeds/feedFetcher.js"
import {
    channelIdFromLink,
    showIdFromLink,
} from "../../domain/sources/sourceLink.js"
import {
    platformOfLink,
    platformOfSource,
    type SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import { sourcePlatforms } from "../platforms/sourcePlatforms.js"
import { fetchSpotifyShow } from "./spotifyShow.js"
import { SpotifyApiError, type SpotifyApi } from "../spotify/spotifyApi.js"
import { fetchSpotifyShowFromApi } from "../spotify/spotifyEpisodes.js"
import { fetchYoutubeFeed } from "./youtubeFeed.js"
import { readRssFeed } from "./rssFeed.js"

export class RssFeedFetcher implements FeedFetcher, SourceLinkResolver {
    readonly #platforms: SourcePlatform[]

    constructor(
        private readonly fetchPage: typeof fetch = createSourceFetch(),
        private readonly trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        /** Polls Spotify shows through the Web API; without it, through the show's web page. */
        private readonly spotify?: SpotifyApi,
    ) {
        this.#platforms = sourcePlatforms(fetchPage)
    }

    /** The production reader, optionally with dev/test-only trusted feed hosts. */
    static guarded(
        trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        userAgent?: string,
        spotify?: SpotifyApi,
    ) {
        return new RssFeedFetcher(
            createSourceFetch({ trustedHosts, userAgent }),
            trustedHosts,
            spotify,
        )
    }

    async resolve(rawRssLink: string): Promise<string> {
        const link = new URL(canonicalizeRssLink(rawRssLink, this.trustedHosts))
        const platform = platformOfLink(this.#platforms, link)
        const resolved = await platform?.resolve(link)
        if (resolved) return resolved
        return resolveSourceLink(rawRssLink, this.fetchPage, this.trustedHosts)
    }

    /**
     * A show through the Web API when it is configured; undefined to read its
     * web page instead: no credentials, credentials Spotify refuses (a
     * rotated secret), or a show not in the configured market.
     */
    async #spotifyFromApi(rssLink: string): Promise<FetchedFeed | undefined> {
        if (!this.spotify) return undefined
        try {
            return await fetchSpotifyShowFromApi(rssLink, this.spotify)
        } catch (error) {
            if (error instanceof SpotifyApiError && error.credentialsRefused)
                return undefined
            throw error
        }
    }

    async fetch(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        const platform = platformOfSource(this.#platforms, rssLink)
        if (platform) return platform.latest(rssLink)
        let failure: SourceUnavailable | undefined
        const fetchProvider: typeof fetch = async (...args) => {
            try {
                return await this.fetchPage(...args)
            } catch (error) {
                if (error instanceof SourceUnavailable) failure = error
                throw error
            }
        }
        try {
            if (
                channelIdFromLink(rssLink) &&
                new URL(rssLink).pathname.endsWith("/videos.xml")
            ) {
                return await fetchYoutubeFeed(
                    rssLink,
                    fetchProvider,
                    options?.existingSourceImageUrl,
                )
            }
            if (showIdFromLink(rssLink)) {
                const fromApi = await this.#spotifyFromApi(rssLink)
                if (fromApi) return fromApi
                return await fetchSpotifyShow(rssLink, fetchProvider)
            }

            return (await readRssFeed(fetchProvider, rssLink)).feed
        } catch (error) {
            throw failure ?? error
        }
    }
}
