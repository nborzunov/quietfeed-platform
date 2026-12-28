import {
    canonicalizeRssLink,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { PlatformsOff } from "../../domain/sources/platformsOff.js"
import { platformOfLink, type PlatformLinks } from "../feeds/sourcePlatform.js"

export interface SourceLinkResolver {
    resolve(rawRssLink: string): Promise<string>
}

/**
 * The one stored link of the Source a pasted link leads to: its platform's
 * answer, or the link itself, tidied, when it is an RSS link. Throws
 * `PlatformOff` when that platform is switched off, if possible before asking.
 */
export async function resolveSourceLink(
    rawRssLink: string,
    platforms: readonly PlatformLinks[] = [],
    trustedHosts?: TrustedFeedHosts,
    platformsOff = PlatformsOff.none,
): Promise<string> {
    const canonical = canonicalizeRssLink(rawRssLink, trustedHosts)
    platformsOff.refuse(canonical)
    const link = new URL(canonical)
    const resolved = await platformOfLink(platforms, link)?.resolve(link)
    if (!resolved) return canonical
    platformsOff.refuse(resolved)
    return resolved
}
