import { randomBytes } from "node:crypto"
import type { ServerResponse } from "node:http"
import type {
    FastifyPluginAsync,
    FastifyReply,
    onResponseHookHandler,
} from "fastify"
import {
    RealtimeUnavailable,
    type RealtimeCloseReason,
    type RealtimeEvent,
    type RealtimeHub,
    type RealtimeSink,
} from "../application/realtime/realtimeHub.js"
import { SESSION_COOKIE } from "./auth.js"
import { SIGNED_OUT } from "./errors.js"
import {
    EVENTS_PATH,
    HEARTBEAT_FRAME,
    READY_FRAME,
    type ReadyMessage,
} from "./eventsProtocol.js"

/** Suggested reconnect delay for plain EventSource clients. */
const RETRY_MS = 2_000
/** A client this far behind is dropped; it resyncs when it reconnects. */
const MAX_BUFFERED_BYTES = 1024 * 1024

const UNAVAILABLE = {
    error: "unavailable",
} as const

export interface EventRouteOptions {
    hub: RealtimeHub
    sessionUserId: (token: string | undefined) => Promise<string | undefined>
}

/**
 * `GET /events`: server-sent events for the signed-in user. Each frame names
 * the bus event (`event:`), carries its JSON payload and a per-stream id.
 * `heartbeat` frames keep proxies from timing the stream out and let clients
 * notice a dead connection. Responds 503 while the broker is down so clients
 * fall back to polling.
 */
export function eventRoutes(options: EventRouteOptions): FastifyPluginAsync {
    const { hub } = options
    return async (app) => {
        app.addHook("preClose", async () => {
            hub.close("shutdown")
        })

        app.get(
            EVENTS_PATH,
            { schema: { hide: true } },
            async (request, reply) => {
                const userId = await options.sessionUserId(
                    request.cookies[SESSION_COOKIE],
                )
                if (!userId)
                    return reply
                        .code(401)
                        .header("cache-control", "no-store")
                        .send(SIGNED_OUT)
                if (!(await hub.available())) return unavailable(reply)

                const resumeFrom = lastEventId(
                    request.headers["last-event-id"],
                    request.query,
                )
                const res = reply.raw
                reply.hijack()
                // Headers set by earlier hooks, such as CORS, still apply.
                for (const [name, value] of Object.entries(reply.getHeaders()))
                    if (value !== undefined) res.setHeader(name, value)
                res.writeHead(200, {
                    "content-type": "text/event-stream; charset=utf-8",
                    "cache-control": "no-store, no-transform",
                    connection: "keep-alive",
                    // Tells nginx-style proxies not to buffer; Caddy flushes event streams.
                    "x-accel-buffering": "no",
                })
                res.flushHeaders()

                const stream = new EventStream(res)
                const ready: ReadyMessage = {
                    resync: resumeFrom !== undefined,
                    heartbeatMs: hub.heartbeatMs,
                }
                stream.write(`retry: ${RETRY_MS}\n`)

                let disconnect: (() => void) | undefined
                res.on("close", () => {
                    stream.ended = true
                    disconnect?.()
                })
                try {
                    disconnect = await hub.connect(userId, stream)
                } catch (error) {
                    if (!(error instanceof RealtimeUnavailable))
                        request.log.warn(
                            { err: error },
                            "could not open event stream",
                        )
                    stream.close("unavailable")
                    return
                }
                if (stream.ended) return disconnect()
                // Not before: the client refetches now what it could have missed.
                stream.frame(READY_FRAME, ready)
            },
        )
    }
}

function unavailable(reply: FastifyReply) {
    return reply
        .code(503)
        .header("cache-control", "no-store")
        .header("retry-after", "30")
        .send(UNAVAILABLE)
}

function lastEventId(header: unknown, query: unknown): string | undefined {
    if (typeof header === "string" && header.length > 0) return header
    if (typeof query !== "object" || query === null) return undefined
    const value = (query as { lastEventId?: unknown }).lastEventId
    return typeof value === "string" && value.length > 0 ? value : undefined
}

/** SSE framing over one hijacked response. */
class EventStream implements RealtimeSink {
    ended = false
    #id = randomBytes(6).toString("base64url")
    #sequence = 0

    constructor(private readonly res: ServerResponse) {}

    send(event: RealtimeEvent) {
        this.#sequence += 1
        this.frame(event.name, event.payload, `${this.#id}-${this.#sequence}`)
    }

    heartbeat() {
        this.frame(HEARTBEAT_FRAME, {})
    }

    close(_reason: RealtimeCloseReason) {
        if (this.ended) return
        this.ended = true
        this.res.end()
    }

    frame(name: string, data: unknown, id?: string) {
        const head = id ? `id: ${id}\n` : ""
        this.write(`${head}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    }

    write(chunk: string) {
        if (this.ended) return
        if (this.res.writableLength > MAX_BUFFERED_BYTES) {
            this.close("unavailable")
            return
        }
        this.res.write(chunk)
    }
}

/**
 * Root `onResponse` hook that reports successful subscribe and unsubscribe
 * requests (`POST`/`DELETE /feed`), after their transaction committed, so the
 * hub can reload that user's Subscription list.
 */
export function subscriptionChangeHook(
    onChange: (userId: string) => void,
): onResponseHookHandler {
    return (request, reply, done) => {
        if (
            request.routeOptions.url === "/feed" &&
            (request.method === "POST" || request.method === "DELETE") &&
            reply.statusCode === 200
        ) {
            const input =
                request.method === "POST" ? request.body : request.query
            const userId = (input as { userId?: unknown } | undefined)?.userId
            if (typeof userId === "string") onChange(userId)
        }
        done()
    }
}
