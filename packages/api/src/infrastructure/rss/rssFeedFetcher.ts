import {
    resolveSourceLink,
    type SourceLinkResolver,
} from "../../application/sources/resolveSourceLink.js"
import { createSourceFetch } from "./sourceTransport.js"
import {
    NO_TRUSTED_FEED_HOSTS,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { PlatformsOff } from "../../domain/sources/platformsOff.js"
import type {
    FeedFetcher,
    FeedFetchOptions,
    FetchedFeed,
    Validator,
} from "../../application/feeds/feedFetcher.js"
import {
    platformOfSource,
    type PlatformLinks,
    type SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import { onlyIfChanged, readIfChanged } from "../http/onlyIfChanged.js"
import { publicFetch } from "../http/publicFetch.js"
import { readSource } from "../platforms/readSource.js"
import { platformLinks, sourcePlatforms } from "../platforms/sourcePlatforms.js"
import type { SpotifyApi } from "../spotify/spotifyApi.js"
import { withFeedPostIds } from "../../application/feeds/feedPostIds.js"
import type {
    FeedPages,
    FoundFeeds,
} from "../../application/feeds/feedPages.js"
import { readRssFeed } from "./rssFeed.js"
import { SiteFeedPages } from "./siteFeedPages.js"

/** Reads every Source: through its platform's adapter, or as an RSS feed. */
export class RssFeedFetcher
    implements FeedFetcher, SourceLinkResolver, FeedPages
{
    readonly #platforms: SourcePlatform[]
    readonly #links: PlatformLinks[]
    readonly #pages: SiteFeedPages

    constructor(
        private readonly fetchPage: typeof fetch = createSourceFetch(),
        private readonly trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        spotify?: SpotifyApi,
        private readonly platformsOff = PlatformsOff.none,
    ) {
        this.#platforms = sourcePlatforms({ fetchSource: fetchPage, spotify })
        this.#links = platformLinks(this.#platforms, fetchPage, trustedHosts)
        this.#pages = new SiteFeedPages(fetchPage, trustedHosts)
    }

    /** The production reader, optionally with dev/test-only trusted feed hosts. */
    static guarded(
        trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        userAgent?: string,
        spotify?: SpotifyApi,
        fetchPage: typeof fetch = publicFetch({ trustedHosts }),
        platformsOff?: PlatformsOff,
    ) {
        return new RssFeedFetcher(
            createSourceFetch({
                trustedHosts,
                userAgent,
                fetchPage: onlyIfChanged(fetchPage),
            }),
            trustedHosts,
            spotify,
            platformsOff,
        )
    }

    resolve(rawRssLink: string): Promise<string> {
        return resolveSourceLink(
            rawRssLink,
            this.#links,
            this.trustedHosts,
            this.platformsOff,
        )
    }

    async feedsAt(link: string): Promise<FoundFeeds> {
        // A platform's own Source is read by its adapter.
        if (platformOfSource(this.#platforms, link)) return { rssLink: link }
        const found = await this.#pages.feedsAt(link)
        if ("choices" in found) return found
        const { rssLink: address, answer } = found
        const rssLink = address === link ? link : await this.resolve(address)
        if (!answer || rssLink !== address) return { rssLink }
        const { fetchPage, validators } = answer
        return {
            rssLink,
            feed: async () => ({
                ...(await this.#readFeed(fetchPage, rssLink)),
                validators,
            }),
        }
    }

    async fetch(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        // Knowing nothing, it always reads.
        return (await this.fetchIfChanged(rssLink, [], options))!
    }

    async fetchIfChanged(
        rssLink: string,
        known: readonly Validator[],
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed | undefined> {
        const { value, validators } = await readIfChanged(known, () =>
            this.#read(rssLink, options),
        )
        return value && { ...value, validators }
    }

    async #read(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        const platform = platformOfSource(this.#platforms, rssLink)
        if (platform) return platform.latest(rssLink, options)
        return this.#readFeed(this.fetchPage, rssLink)
    }

    async #readFeed(
        fetchPage: typeof fetch,
        rssLink: string,
    ): Promise<FetchedFeed> {
        const feed = await readSource(
            fetchPage,
            async (fetchPage) => (await readRssFeed(fetchPage, rssLink)).feed,
        )
        return { ...feed, items: withFeedPostIds(feed.items, rssLink) }
    }
}
