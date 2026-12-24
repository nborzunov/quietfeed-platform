import type { PlatformLinks } from "../../application/feeds/sourcePlatform.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    isMediumHost,
    isMediumTopicFeed,
    MEDIUM_FEEDS,
    mediumFeedFromLink,
} from "../../domain/sources/sourceLink.js"
import { readPageHtml, UnreadableAnswer } from "../platforms/readAnswer.js"
import { parseRssFeed } from "../rss/rssFeed.js"

/**
 * Links to Medium writers and publications, whose Sources are the RSS feeds
 * Medium gives them. Its web pages refuse readers like this one, so the feed's
 * address comes from the link, and the feed says whose it is.
 */
export class MediumLinks implements PlatformLinks {
    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        return isMediumHost(link.hostname) && !isMediumTopicFeed(link)
    }

    async resolve(link: URL): Promise<string> {
        const feed = mediumFeedFromLink(link)
        if (!feed) throw new InvalidProfileLink()
        const onMedium = feed.startsWith(MEDIUM_FEEDS)
        if (onMedium && link.href === feed) return feed

        const home = await this.#homeOf(feed)
        if (onMedium || !home) return feed
        // `name.medium.com` is a writer's, or a publication's own address.
        return mediumFeedFromLink(home) ?? feed
    }

    /** The page a feed says it belongs to. */
    async #homeOf(feed: string): Promise<URL | undefined> {
        try {
            const xml = await readPageHtml(this.fetchSource, new URL(feed))
            const { siteLink } = await parseRssFeed(xml, feed)
            return siteLink && URL.canParse(siteLink)
                ? new URL(siteLink)
                : undefined
        } catch (error) {
            if (!(error instanceof SourceUnavailable))
                throw new UnreadableAnswer()
            throw error.removed ? new UnreadableProfile() : error
        }
    }
}
