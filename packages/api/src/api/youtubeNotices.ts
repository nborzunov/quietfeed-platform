import type { FastifyPluginAsync } from "fastify"
import {
    confirmLease,
    receiveNotice,
    type ReceiveNoticeDeps,
} from "../application/sources/receiveNotice.js"

/**
 * Where YouTube's hub reaches us: it asks whether a request was ours, and
 * sends its Notices. Each channel has an address of its own.
 */
export function youtubeNoticeRoutes(
    deps: ReceiveNoticeDeps,
    now: () => Date = () => new Date(),
): FastifyPluginAsync {
    return async (app) => {
        app.removeAllContentTypeParsers()
        app.addContentTypeParser(
            "*",
            { parseAs: "buffer", bodyLimit: 256 * 1024 },
            (_request, body, done) => done(null, body),
        )
        // The ordinary request log would hold the address.
        const options = { schema: { hide: true }, logLevel: "silent" } as const
        const path = "/youtube-notices/:address"

        app.get<{
            Params: { address: string }
            Querystring: Record<string, unknown>
        }>(path, options, async ({ params, query }, reply) => {
            const ours = await confirmLease(
                {
                    address: params.address,
                    mode: text(query["hub.mode"]),
                    topic: text(query["hub.topic"]),
                    leaseSeconds: Number(text(query["hub.lease_seconds"])),
                },
                deps,
                now(),
            )
            if (!ours) return reply.code(404).send()
            return reply
                .type("text/plain; charset=utf-8")
                .header("x-content-type-options", "nosniff")
                .send(text(query["hub.challenge"]).slice(0, 500))
        })

        app.post<{ Params: { address: string } }>(
            path,
            options,
            async ({ params, body, headers }, reply) => {
                const result = await receiveNotice(
                    {
                        address: params.address,
                        signature: text(headers["x-hub-signature"]),
                        body: Buffer.isBuffer(body) ? body : Buffer.alloc(0),
                    },
                    deps,
                    now(),
                )
                // WebSub: a wrong signature is not told to the sender.
                return reply.code(result === "unknown" ? 404 : 204).send()
            },
        )
    }
}

const text = (value: unknown) => (typeof value === "string" ? value : "")
