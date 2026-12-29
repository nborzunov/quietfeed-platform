/**
 * Feeds one paying member gets an address of their own for. A Source is shared
 * by everyone who follows it, so such an address would give paid episodes away.
 */
export class PersonalFeed extends Error {
    constructor() {
        super("This feed's address is personal to one member")
    }
}

/**
 * The addresses known to be personal, by host and shape; the second
 * group is the member's own part. An unusual address on any other host is no reason to
 * refuse it: ordinary feeds have long tokens and query parameters too.
 */
const SHAPES: { host: RegExp; address: RegExp }[] = [
    // https://www.patreon.com/rss/<creator>?auth=<token>
    {
        host: /^(?:www\.)?patreon\.com$/,
        address: /^(\/rss(?:\/[^?]*)?\?(?:.*&)?auth=)([^&]+)/i,
    },
    // https://pinecast.com/feed/<show>/sub/<token>
    {
        host: /^(?:www\.)?pinecast\.com$/,
        address: /^(\/feed\/[^/?]+\/sub\/)([^/?]+)/i,
    },
    // https://anchor.fm/s/<show>/podcast/auth/<token>
    {
        host: /^(?:www\.)?anchor\.fm$/,
        address: /^(\/s\/[^/?]+\/podcast\/auth\/)([^/?]+)/i,
    },
]

function parts(link: string) {
    // An address without its scheme is no link yet, but holds the secret too.
    const text = link.trim()
    const url = [text, `https://${text}`].find((address) =>
        /^https?:/i.test(address) ? URL.canParse(address) : false,
    )
    if (!url) return undefined
    const { origin, hostname, pathname, search } = new URL(url)
    const host = hostname.toLowerCase().replace(/\.$/, "")
    // Some links double a slash; the host reads them the same.
    const address = pathname.replace(/\/{2,}/g, "/") + search
    const shape = SHAPES.find(
        (known) => known.host.test(host) && known.address.test(address),
    )
    const start = shape && address.match(shape.address)![1]!
    return start === undefined ? undefined : { origin, start }
}

export function isPersonalFeed(link: string): boolean {
    return parts(link) !== undefined
}

/**
 * The address with `mark` in place of the member's own part, to name the feed
 * in a report: still recognised as personal, and of no use to anyone.
 */
export function withoutPersonalPart(link: string, mark: string): string {
    const found = parts(link)
    return found ? `${found.origin}${found.start}${mark}` : link
}
