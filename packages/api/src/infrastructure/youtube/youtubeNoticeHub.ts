import { createHmac, timingSafeEqual } from "node:crypto"
import {
    HubUnavailable,
    type NoticeHub,
} from "../../application/sources/noticeHub.js"
import {
    LEASE_WANTED_MS,
    type NoticeLease,
    type NoticeRequest,
} from "../../domain/sources/noticeLease.js"
import { channelIdFromLink } from "../../domain/sources/sourceLink.js"

const HUB = "https://pubsubhubbub.appspot.com/subscribe"
/** The hub signs with the first; WebSub allows the others. */
const ALGORITHMS = ["sha1", "sha256", "sha384", "sha512"]

/**
 * YouTube's hub (WebSub). It takes and confirms channels under both addresses
 * of their feed, but was seen to send Notices only for the older one, under
 * `/xml` (#138, tried on 2026-12-29).
 */
export class YouTubeNoticeHub implements NoticeHub {
    constructor(
        /** Where the hub reaches the API, without a slash at the end. */
        private readonly publicUrl: string,
        private readonly fetchHub: typeof fetch,
    ) {}

    topicOf(rssLink: string): string | undefined {
        const channel = channelIdFromLink(rssLink)
        return channel === undefined
            ? undefined
            : `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channel}`
    }

    async ask(request: NoticeRequest, lease: NoticeLease): Promise<void> {
        const topic = this.topicOf(lease.rssLink)
        if (!topic) return
        let response: Response
        try {
            response = await this.fetchHub(HUB, {
                method: "POST",
                headers: {
                    "content-type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                    "hub.mode": request,
                    "hub.topic": topic,
                    "hub.callback": `${this.publicUrl}/youtube-notices/${lease.address}`,
                    "hub.secret": lease.secret,
                    "hub.lease_seconds": String(LEASE_WANTED_MS / 1000),
                    "hub.verify": "async",
                }).toString(),
                signal: AbortSignal.timeout(10_000),
            })
        } catch (error) {
            throw new HubUnavailable(error)
        }
        await response.body?.cancel()
        if (!response.ok)
            throw new HubUnavailable(new Error(`Status ${response.status}`))
    }

    signed(lease: NoticeLease, body: Uint8Array, signature: string): boolean {
        const [algorithm = "", sent = ""] = signature.split("=")
        if (!ALGORITHMS.includes(algorithm)) return false
        const expected = createHmac(algorithm, lease.secret)
            .update(body)
            .digest()
        const given = Buffer.from(sent, "hex")
        return (
            given.length === expected.length && timingSafeEqual(given, expected)
        )
    }
}

/**
 * The API's address when YouTube can reach it; undefined on a computer of
 * one's own, where channels are only polled.
 */
export function publicApiUrl(apiUrl: string): string | undefined {
    if (!URL.canParse(apiUrl)) return undefined
    const { protocol, hostname } = new URL(apiUrl)
    const reachable =
        protocol === "https:" &&
        hostname.includes(".") &&
        !/^[\d.]+$|\.(?:local|localhost|internal|test)$/.test(hostname)
    return reachable ? apiUrl.replace(/\/+$/, "") : undefined
}
