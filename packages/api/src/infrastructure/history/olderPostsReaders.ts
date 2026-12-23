import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import { platformOfSource } from "../../application/feeds/sourcePlatform.js"
import {
    sourcePlatforms,
    type SourcePlatformsOptions,
} from "../platforms/sourcePlatforms.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"
import { createSourceFetch } from "../rss/sourceTransport.js"

export interface OlderPostsReadersOptions extends Partial<SourcePlatformsOptions> {
    log: { warn(details: object, message: string): void }
}

/**
 * Picks each Source's older-Posts reader: its platform's, or its RSS feed's
 * (WordPress blogs and Substack publications page further). A platform whose
 * key is missing has none, which is logged once.
 */
export function olderPostsReaders({
    log,
    fetchSource = createSourceFetch(),
    ...options
}: OlderPostsReadersOptions): OlderPostsReaders {
    const rss = new RssOlderPosts(fetchSource)
    const platforms = sourcePlatforms({ ...options, fetchSource })
    const warned = new Set<string>()
    return {
        readerFor(rssLink) {
            const platform = platformOfSource(platforms, rssLink)
            if (!platform) return rss
            const { olderPosts } = platform
            if (!("missingKey" in olderPosts)) return olderPosts
            const { missingKey } = olderPosts
            if (!warned.has(missingKey)) {
                warned.add(missingKey)
                log.warn({}, missingKey)
            }
            return undefined
        },
    }
}
