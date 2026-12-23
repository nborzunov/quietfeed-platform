import { showIdFromLink } from "../../domain/sources/sourceLink.js"
import { crawlerUserAgent } from "../http/crawlerUserAgent.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import {
    canonicalizeRssLink,
    isPublicAddress,
    isTrustedFeedHost,
    NO_TRUSTED_FEED_HOSTS,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { InvalidRawRssLink } from "../../domain/sources/source.js"

/** When a refusing host says to come back: its `retry-after`, or its limit's reset. */
function askedRetryAt(response: Response): number | undefined {
    const retry = response.headers.get("retry-after")
    if (retry) {
        const at = /^\d+$/.test(retry)
            ? Date.now() + Number(retry) * 1000
            : Date.parse(retry)
        return Number.isFinite(at) ? at : undefined
    }
    const reset = response.headers.get("ratelimit-reset") ?? ""
    if (response.status !== 429 || !/^\d+$/.test(reset)) return undefined
    // Bluesky gives a Unix time in seconds; the standard, the seconds left.
    const seconds = Number(reset)
    return seconds > 1e9 ? seconds * 1000 : Date.now() + seconds * 1000
}

// One transport seam owns DNS and every HTTP hop, including redirects.
// Injecting it into a Source reader also controls RSS XML requests and artwork discovery.
export function createSourceFetch(
    options: {
        fetchPage?: typeof fetch
        userAgent?: string
        resolveHost?: (hostname: string) => Promise<readonly string[]>
        /** Dev/test-only hosts exempt from the private-address guard; empty by default. */
        trustedHosts?: TrustedFeedHosts
    } = {},
): typeof fetch {
    const fetchPage = options.fetchPage ?? fetch
    const userAgent = options.userAgent ?? crawlerUserAgent()
    const trusted = options.trustedHosts ?? NO_TRUSTED_FEED_HOSTS
    const resolveHost =
        options.resolveHost ??
        (async (hostname) => {
            const records = await lookup(hostname, {
                all: true,
                verbatim: true,
            })
            return records.map((record) => record.address)
        })

    return async (input, init) => {
        let target = new URL(
            input instanceof Request ? input.url : String(input),
        )
        for (let redirects = 0; redirects <= 5; redirects += 1) {
            canonicalizeRssLink(target.toString(), trusted)
            const hostname = target.hostname.replace(/^\[|\]$/g, "")
            if (isIP(hostname) === 0 && !isTrustedFeedHost(target, trusted)) {
                let addresses: readonly string[]
                try {
                    addresses = await resolveHost(hostname)
                } catch {
                    throw new InvalidRawRssLink()
                }
                if (
                    addresses.length === 0 ||
                    addresses.some((address) => !isPublicAddress(address))
                ) {
                    throw new InvalidRawRssLink()
                }
            }

            const request =
                input instanceof Request ? new Request(target, input) : target
            const headers = new Headers(
                init?.headers ??
                    (request instanceof Request ? request.headers : undefined),
            )
            // Spotify returns a metadata-only shell without episode state for
            // the crawler agent. Scope its compatibility value to show pages,
            // and recalculate it on each hop so redirects cannot carry it away.
            const spotifyShow =
                target.origin === "https://open.spotify.com" &&
                showIdFromLink(target.href)
            headers.set("user-agent", spotifyShow ? "Mozilla/5.0" : userAgent)
            const response = await fetchPage(request, {
                ...init,
                headers,
                redirect: "manual",
                signal:
                    init?.signal ??
                    (input instanceof Request
                        ? input.signal
                        : AbortSignal.timeout(15_000)),
            })
            if (
                !response.ok &&
                ![301, 302, 303, 307, 308].includes(response.status)
            ) {
                throw new SourceUnavailable(
                    response.status === 404
                        ? "Source was not found (404)"
                        : response.status === 410
                          ? "Source was deleted (410)"
                          : `Provider unavailable (${response.status})`,
                    askedRetryAt(response),
                    response.status === 404 || response.status === 410,
                    response.status,
                )
            }
            if (![301, 302, 303, 307, 308].includes(response.status))
                return response
            const location = response.headers.get("location")
            if (!location) return response
            await response.body?.cancel()
            if (redirects === 5) throw new InvalidRawRssLink()
            target = new URL(location, target)
        }
        throw new InvalidRawRssLink()
    }
}
