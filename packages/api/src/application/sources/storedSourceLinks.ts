import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SourceLinkResolver } from "./resolveSourceLink.js"

export interface StoredSourceLinks {
    /**
     * `beforeAsking` runs before a link that is not stored is asked for
     * outside, and stops that by throwing.
     */
    resolve(
        rawRssLink: string,
        beforeAsking?: () => Promise<void>,
    ): Promise<string>
}

/**
 * Resolves links, but knows a stored Source's own link without asking its
 * platform: reading, refreshing and unsubscribing keep working while the
 * platform is down or after the account is gone. A Source that never loaded
 * is resolved again, because its link may have been read wrongly. Not for
 * preview and subscribe, where the platform says whether an account may
 * still be followed.
 */
export function storedSourceLinks(
    sources: Pick<SourceRepository, "findByLink">,
    resolver: SourceLinkResolver,
    trustedHosts?: TrustedFeedHosts,
): StoredSourceLinks {
    return {
        async resolve(rawRssLink, beforeAsking) {
            const link = canonicalizeRssLink(rawRssLink, trustedHosts)
            const source = await sources.findByLink(link)
            if (source && source.lastFetchAt.getTime() > 0) return link
            await beforeAsking?.()
            return resolver.resolve(rawRssLink)
        },
    }
}
