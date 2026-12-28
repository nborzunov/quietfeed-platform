import { createHmac, timingSafeEqual } from "node:crypto"
import type { FastifyPluginAsync } from "fastify"

/**
 * Try-out for #138, to be removed with it: writes to the log what YouTube's
 * hub sends for a few channels registered by hand, and does nothing else. It
 * answers how long a lease lasts, whether the hub signs its Notices and how
 * soon they arrive. A Notice is the hub's message that a channel uploaded or
 * changed a video.
 */
export type NoticeTrialLog = {
    info: (facts: Record<string, unknown>, message: string) => void
}

const derived = (secret: string, purpose: string) =>
    createHmac("sha256", secret).update(purpose).digest("hex")

/** The part of the callback address that can't be guessed. */
export const trialAddress = (secret: string) => derived(secret, "address")

/** What the hub is asked to sign its Notices with. */
export const trialSigningKey = (secret: string) => derived(secret, "signature")

const CHANNEL_TOPIC =
    /^https:\/\/www\.youtube\.com\/(?:xml\/)?feeds\/videos\.xml\?channel_id=(UC[\w-]{22})$/

export function youtubeNoticeTrialRoutes({
    secret,
    log,
}: {
    secret: string
    log: NoticeTrialLog
}): FastifyPluginAsync {
    const address = trialAddress(secret)
    const signingKey = trialSigningKey(secret)
    return async (app) => {
        app.removeAllContentTypeParsers()
        app.addContentTypeParser(
            "*",
            { parseAs: "buffer", bodyLimit: 64 * 1024 },
            (_request, body, done) => done(null, body),
        )
        // The ordinary request log would hold the address.
        const options = { schema: { hide: true }, logLevel: "silent" } as const

        app.get<{
            Params: { address: string }
            Querystring: Record<string, unknown>
        }>("/youtube-notices/:address", options, async (request, reply) => {
            const mode = text(request.query["hub.mode"])
            const channel = text(request.query["hub.topic"]).match(
                CHANNEL_TOPIC,
            )?.[1]
            if (!same(request.params.address, address) || !channel)
                return reply.code(404).send()
            log.info(
                {
                    mode,
                    channel,
                    leaseSeconds: text(request.query["hub.lease_seconds"]),
                    reason: text(request.query["hub.reason"]).slice(0, 200),
                },
                "youtube notice trial: confirmation",
            )
            return reply
                .type("text/plain; charset=utf-8")
                .header("x-content-type-options", "nosniff")
                .send(text(request.query["hub.challenge"]).slice(0, 500))
        })

        app.post<{ Params: { address: string } }>(
            "/youtube-notices/:address",
            options,
            async (request, reply) => {
                if (!same(request.params.address, address))
                    return reply.code(404).send()
                const body = Buffer.isBuffer(request.body)
                    ? request.body
                    : Buffer.alloc(0)
                const xml = body.toString("utf8")
                log.info(
                    {
                        video: element(xml, "yt:videoId"),
                        channel: element(xml, "yt:channelId"),
                        published: element(xml, "published"),
                        updated: element(xml, "updated"),
                        deleted: xml.includes("<at:deleted-entry"),
                        entries: xml.split("<entry>").length - 1,
                        signature: signature(
                            text(request.headers["x-hub-signature"]),
                            body,
                            signingKey,
                        ),
                        headers: Object.keys(request.headers).sort(),
                        bytes: body.length,
                    },
                    "youtube notice trial: notice",
                )
                return reply.code(204).send()
            },
        )
    }
}

const text = (value: unknown) => (typeof value === "string" ? value : "")

function same(given: string, expected: string): boolean {
    const [a, b] = [Buffer.from(given), Buffer.from(expected)]
    return a.length === b.length && timingSafeEqual(a, b)
}

/** The first entry's own value: the feed around it has an `updated` too. */
function element(xml: string, name: string): string | undefined {
    const entry = Math.max(0, xml.indexOf("<entry>"))
    const start = xml.indexOf(`<${name}>`, entry)
    if (start < 0) return undefined
    const from = start + name.length + 2
    const end = xml.indexOf("<", from)
    return end < 0 ? undefined : xml.slice(from, Math.min(end, from + 100))
}

function signature(header: string, body: Buffer, key: string): string {
    if (!header) return "none"
    const [algorithm = "", sent = ""] = header.split("=")
    if (!["sha1", "sha256", "sha384", "sha512"].includes(algorithm))
        return "unknown"
    const expected = createHmac(algorithm, key).update(body).digest("hex")
    return `${algorithm} ${same(sent.toLowerCase(), expected) ? "valid" : "wrong"}`
}
