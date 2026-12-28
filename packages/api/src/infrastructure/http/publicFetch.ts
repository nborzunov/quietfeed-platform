import { Agent, fetch as undiciFetch } from "undici"
import {
    isTrustedFeedHost,
    NO_TRUSTED_FEED_HOSTS,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import { isPublicAddress } from "../../domain/sources/publicAddress.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import {
    blockedAddressIn,
    guardedLookup,
    systemResolve,
    type ResolveHost,
} from "./guardedLookup.js"

/** The largest answer of a Source we read, unpacked. A daily podcast's whole feed can have over 20 MB. */
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024

/**
 * The fetch under the Source transport. It connects only to public addresses,
 * checked at the connection itself, so that a name cannot change its address
 * after a check; and it stops reading an answer over `maxBytes`. The transport
 * checks links that name an address directly.
 */
export function publicFetch(
    options: {
        /** Dev/test-only hosts that may have a private address. */
        trustedHosts?: TrustedFeedHosts
        resolve?: ResolveHost
        isAllowedAddress?: (address: string) => boolean
        maxBytes?: number
    } = {},
): typeof fetch {
    const trusted = options.trustedHosts ?? NO_TRUSTED_FEED_HOSTS
    const maxBytes = options.maxBytes ?? MAX_SOURCE_BYTES
    const guarded = new Agent({
        connect: {
            lookup: guardedLookup(
                options.resolve ?? systemResolve,
                options.isAllowedAddress ?? isPublicAddress,
            ),
        },
    })
    return async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        let response: Response
        try {
            // Its own fetch, because the agent has to be of the same version.
            response = (await undiciFetch(url, {
                method: request.method,
                headers: [...request.headers],
                redirect: request.redirect,
                signal: request.signal,
                ...(request.body ? { body: await request.arrayBuffer() } : {}),
                ...(isTrustedFeedHost(url, trusted)
                    ? {}
                    : { dispatcher: guarded }),
            })) as unknown as Response
        } catch (error) {
            if (blockedAddressIn(error)) throw new InvalidRawRssLink()
            throw error
        }
        return limited(response, maxBytes)
    }
}

/** The response, whose body fails once it is longer than `maxBytes`. */
async function limited(
    response: Response,
    maxBytes: number,
): Promise<Response> {
    const { status, headers, url } = response
    const tooLarge = () =>
        new SourceUnavailable("Source is too large", undefined, false, status)
    if (Number(headers.get("content-length")) > maxBytes) {
        await response.body?.cancel()
        throw tooLarge()
    }
    let read = 0
    const body = response.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                read += chunk.byteLength
                if (read > maxBytes) throw tooLarge()
                controller.enqueue(chunk)
            },
        }),
    )
    const whole = new Response(body ?? null, {
        // Some sites refuse with a made-up status, such as 999.
        status: Math.min(status, 599),
        headers: [...headers],
    })
    Object.defineProperty(whole, "status", { value: status })
    // Readers tell a redirect by the address, which a new Response lacks.
    Object.defineProperty(whole, "url", { value: url })
    return whole
}
