import { crawlerUserAgent } from "../http/crawlerUserAgent.js"
import { isIP } from "node:net"
import { Agent, request, type Dispatcher } from "undici"
import {
    ImageRejected,
    type FetchedImage,
    type ImageFetcher,
} from "../../application/images/imageArchive.js"
import { isPublicAddress } from "../../domain/sources/publicAddress.js"
import {
    blockedAddressIn,
    guardedLookup,
    systemResolve,
    type ResolveHost,
} from "../http/guardedLookup.js"

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_REDIRECTS = 5

/** Declared types we download; the processor then checks the actual bytes. */
export const ALLOWED_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/pjpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif",
])

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
/** Provider answers worth retrying; every other non-2xx is permanent. */
const TRANSIENT_STATUSES = new Set([408, 425, 429])

export interface GuardedImageFetcherOptions {
    userAgent?: string
    /** DNS resolution; defaults to the system resolver with every address. */
    resolve?: ResolveHost
    /** Address policy; tests widen it to reach a local server. */
    isAllowedAddress?: (address: string) => boolean
    maxBytes?: number
    maxRedirects?: number
    connectTimeoutMs?: number
    headersTimeoutMs?: number
    bodyTimeoutMs?: number
    /** Upper bound for the whole download including redirects. */
    totalTimeoutMs?: number
}

function rejectedCause(error: unknown): ImageRejected | undefined {
    if (error instanceof ImageRejected) return error
    const blocked = blockedAddressIn(error)
    return blocked && new ImageRejected(blocked.message)
}

function checkTarget(url: URL, isAllowedAddress: (a: string) => boolean) {
    if (url.protocol !== "http:" && url.protocol !== "https:")
        throw new ImageRejected("Only http and https images are fetched")
    if (url.username || url.password)
        throw new ImageRejected("Image URLs with credentials are refused")
    const host = url.hostname.replace(/^\[|\]$/g, "")
    // Literal IPs skip `lookup` in net.connect, so they are checked here.
    if (isIP(host) !== 0 && !isAllowedAddress(host))
        throw new ImageRejected("Image host is a non-public address")
}

function contentType(headers: Dispatcher.ResponseData["headers"]): string {
    const value = headers["content-type"]
    const raw = Array.isArray(value) ? value[0] : value
    return (raw ?? "").split(";")[0]!.trim().toLowerCase()
}

function contentLength(headers: Dispatcher.ResponseData["headers"]) {
    const value = headers["content-length"]
    const raw = Array.isArray(value) ? value[0] : value
    if (raw === undefined) return undefined
    const length = Number(raw)
    return Number.isFinite(length) ? length : undefined
}

/** Drops a body without reading it; the resulting abort is expected. */
function discard(body: Dispatcher.ResponseData["body"]): void {
    body.on("error", () => undefined)
    body.destroy()
}

async function readLimited(
    body: Dispatcher.ResponseData["body"],
    maxBytes: number,
): Promise<Buffer> {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of body) {
        total += (chunk as Buffer).length
        if (total > maxBytes) {
            discard(body)
            throw new ImageRejected("Image is larger than the size limit")
        }
        chunks.push(chunk as Buffer)
    }
    return Buffer.concat(chunks, total)
}

/**
 * The image downloader with the SSRF guard: every connection resolves through
 * `guardedLookup`, literal IP hosts are checked directly, redirects are
 * followed by hand with the same checks on every hop, and bodies are limited to
 * `maxBytes` image content with timeouts. Permanent refusals throw
 * `ImageRejected`; network errors, timeouts and 5xx throw plain errors.
 */
export function createGuardedImageFetcher(
    options: GuardedImageFetcherOptions = {},
): ImageFetcher & { close(): Promise<void> } {
    const userAgent = options.userAgent ?? crawlerUserAgent()
    const isAllowedAddress = options.isAllowedAddress ?? isPublicAddress
    const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES
    const maxRedirects = options.maxRedirects ?? MAX_IMAGE_REDIRECTS
    const agent = new Agent({
        connect: {
            lookup: guardedLookup(
                options.resolve ?? systemResolve,
                isAllowedAddress,
            ),
            timeout: options.connectTimeoutMs ?? 5_000,
        },
        headersTimeout: options.headersTimeoutMs ?? 10_000,
        bodyTimeout: options.bodyTimeoutMs ?? 10_000,
        maxResponseSize: maxBytes,
    })

    return {
        async fetch(url, fetchOptions = {}): Promise<FetchedImage> {
            const timeout = AbortSignal.timeout(
                options.totalTimeoutMs ?? 30_000,
            )
            const signal = fetchOptions.signal
                ? AbortSignal.any([fetchOptions.signal, timeout])
                : timeout
            let target: URL
            try {
                target = new URL(url)
            } catch {
                throw new ImageRejected("Image URL is invalid")
            }
            for (let hop = 0; ; hop += 1) {
                checkTarget(target, isAllowedAddress)
                let response: Dispatcher.ResponseData
                try {
                    response = await request(target, {
                        method: "GET",
                        dispatcher: agent,
                        signal,
                        headers: {
                            accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9",
                            "accept-encoding": "identity",
                            "user-agent": userAgent,
                        },
                    })
                } catch (error) {
                    const rejected = rejectedCause(error)
                    if (rejected) throw rejected
                    if (
                        (error as { code?: string }).code ===
                        "UND_ERR_RES_EXCEEDED_MAX_SIZE"
                    )
                        throw new ImageRejected(
                            "Image is larger than the size limit",
                        )
                    throw error
                }

                const { statusCode, headers, body } = response
                if (REDIRECT_STATUSES.has(statusCode)) {
                    await body.dump()
                    const location = headers.location
                    const next = Array.isArray(location)
                        ? location[0]
                        : location
                    if (!next)
                        throw new ImageRejected("Redirect without a location")
                    if (hop >= maxRedirects)
                        throw new ImageRejected("Too many image redirects")
                    try {
                        target = new URL(next, target)
                    } catch {
                        throw new ImageRejected("Redirect location is invalid")
                    }
                    continue
                }
                if (statusCode < 200 || statusCode >= 300) {
                    await body.dump()
                    const message = `Image provider answered ${statusCode}`
                    if (statusCode >= 500 || TRANSIENT_STATUSES.has(statusCode))
                        throw new Error(message)
                    throw new ImageRejected(message)
                }
                const type = contentType(headers)
                if (!ALLOWED_IMAGE_TYPES.has(type)) {
                    discard(body)
                    throw new ImageRejected(
                        `Content type ${type || "(none)"} is not an image`,
                    )
                }
                const length = contentLength(headers)
                if (length !== undefined && length > maxBytes) {
                    discard(body)
                    throw new ImageRejected(
                        "Image is larger than the size limit",
                    )
                }
                try {
                    const bytes = await readLimited(body, maxBytes)
                    return { bytes, contentType: type }
                } catch (error) {
                    const rejected = rejectedCause(error)
                    if (rejected) throw rejected
                    if (
                        (error as { code?: string }).code ===
                        "UND_ERR_RES_EXCEEDED_MAX_SIZE"
                    )
                        throw new ImageRejected(
                            "Image is larger than the size limit",
                        )
                    throw error
                }
            }
        },
        async close() {
            await agent.close()
        },
    }
}
