import type { PlatformLinks } from "../../application/feeds/sourcePlatform.js"
import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import {
    InvalidProfileLink,
    InvalidRawRssLink,
    PodcastWithoutFeed,
    UnknownPodcast,
} from "../../domain/sources/source.js"
import {
    applePodcastFromLink,
    isApplePodcastsLink,
} from "../../domain/sources/sourceLink.js"
import { readJson, UnreadableAnswer } from "../platforms/readAnswer.js"

type Lookup = { results?: { kind?: unknown; feedUrl?: unknown }[] }

/**
 * Links to shows, and to their episodes, in Apple Podcasts. Apple only lists
 * podcasts: the Source is the show's own RSS feed, which Apple's lookup names.
 */
export class ApplePodcastsLinks implements PlatformLinks {
    constructor(
        private readonly fetchSource: typeof fetch,
        private readonly trustedHosts?: TrustedFeedHosts,
    ) {}

    handles(link: URL): boolean {
        return isApplePodcastsLink(link)
    }

    async resolve(link: URL): Promise<string> {
        const show = applePodcastFromLink(link)
        if (!show) throw new InvalidProfileLink()
        const lookup = new URL("https://itunes.apple.com/lookup")
        lookup.searchParams.set("id", show.id)
        lookup.searchParams.set("entity", "podcast")
        // Some shows are listed in one country's store only.
        if (show.country) lookup.searchParams.set("country", show.country)
        const { results } = await readJson<Lookup>(this.fetchSource, lookup)
        if (!Array.isArray(results)) throw new UnreadableAnswer()
        const found = results.find(({ kind }) => kind === "podcast")
        if (!found) throw new UnknownPodcast()
        if (typeof found.feedUrl !== "string") throw new PodcastWithoutFeed()
        try {
            return canonicalizeRssLink(found.feedUrl, this.trustedHosts)
        } catch (error) {
            if (error instanceof InvalidRawRssLink)
                throw new PodcastWithoutFeed()
            throw error
        }
    }
}
