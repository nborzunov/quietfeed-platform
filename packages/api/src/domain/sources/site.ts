/** Services whose Sources live on many hosts of theirs. */
const SHARED_DOMAINS = [
    "bandcamp.com",
    "blogspot.com",
    "medium.com",
    "soundcloud.com",
    "substack.com",
    "tumblr.com",
    "wordpress.com",
    "youtube.com",
]

/**
 * The site a Source is read from: what requests are limited to, so that one
 * site is never asked for two Sources at once and its request to wait counts
 * for all of them. A service with many hosts is one site; any other Source's
 * site is its host. `sources.site` stores it, so a change here needs a
 * migration of the stored ones.
 */
export function siteOf(rssLink: string): string {
    if (!URL.canParse(rssLink)) return rssLink
    const host = new URL(rssLink).hostname.replace(/^www\.|\.$/g, "")
    return (
        SHARED_DOMAINS.find(
            (domain) => host === domain || host.endsWith(`.${domain}`),
        ) ?? host
    )
}
