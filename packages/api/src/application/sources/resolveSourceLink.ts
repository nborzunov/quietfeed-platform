import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { platformOfLink, type SourcePlatform } from "../feeds/sourcePlatform.js"

export interface SourceLinkResolver {
    resolve(rawRssLink: string): Promise<string>
}

/**
 * The one stored link of the Source a pasted link leads to: its platform's
 * answer, or the link itself, tidied, when it is an RSS link.
 */
export async function resolveSourceLink(
    rawRssLink: string,
    platforms: readonly SourcePlatform[] = [],
    trustedHosts?: TrustedFeedHosts,
): Promise<string> {
    const canonical = canonicalizeRssLink(rawRssLink, trustedHosts)
    const link = new URL(canonical)
    const resolved = await platformOfLink(platforms, link)?.resolve(link)
    return resolved ?? canonical
}
