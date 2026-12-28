import { isIP } from "node:net"
import { isPublicAddress } from "./publicAddress.js"
import { InvalidRawRssLink } from "./source.js"

function isLocalName(hostname: string): boolean {
    const name = hostname.toLowerCase().replace(/\.$/, "")
    return (
        name === "localhost" ||
        name.endsWith(".localhost") ||
        name.endsWith(".local")
    )
}

/**
 * Hosts (`host:port`, lowercase) exempt from the private-address guard. Only the
 * dev/test escape hatch (`DEV_TRUSTED_FEED_HOSTS`, ignored in production) fills it;
 * by default it is empty and every loopback/private host is refused.
 */
export type TrustedFeedHosts = ReadonlySet<string>

export const NO_TRUSTED_FEED_HOSTS: TrustedFeedHosts = new Set()

export function isTrustedFeedHost(
    url: URL,
    trusted: TrustedFeedHosts,
): boolean {
    return trusted.size > 0 && trusted.has(url.host.toLowerCase())
}

// Source identity is deterministic; DNS and HTTP checks belong to the transport adapter.
export function canonicalizeRssLink(
    rawRssLink: string,
    trusted: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
): string {
    let url: URL
    try {
        url = new URL(rawRssLink.trim())
    } catch {
        throw new InvalidRawRssLink()
    }
    if (url.protocol !== "http:" && url.protocol !== "https:")
        throw new InvalidRawRssLink()
    if (url.username !== "" || url.password !== "")
        throw new InvalidRawRssLink()

    const host = url.hostname.replace(/^\[|\]$/g, "")
    if (host.length === 0) throw new InvalidRawRssLink()
    if (!isTrustedFeedHost(url, trusted)) {
        if (isLocalName(host)) throw new InvalidRawRssLink()
        if (isIP(host) !== 0 && !isPublicAddress(host))
            throw new InvalidRawRssLink()
    }

    url.hash = ""
    const pathname = url.pathname.replace(/\/+$/, "")
    if (pathname.length === 0) {
        url.pathname = "/"
        return url.search.length === 0 ? url.origin : url.toString()
    }
    url.pathname = pathname
    return url.toString()
}
