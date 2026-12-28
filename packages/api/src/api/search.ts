import rateLimit, { type RateLimitPluginOptions } from "@fastify/rate-limit"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import {
    searchPosts,
    type SearchPostsDeps,
} from "../application/search/searchPosts.js"
import { SearchUnavailable } from "../domain/search/postSearchIndex.js"
import { searchPostsContract } from "./contracts/index.js"
import {
    SEARCH_UNAVAILABLE,
    UNAVAILABLE_RETRY_AFTER_SECONDS,
} from "./errors.js"
import { postSummaryView } from "./postViews.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"

declare module "fastify" {
    interface FastifyRequest {
        /** A 5xx answer for an outage readers are told about; not a server fault to report. */
        isKnownOutage?: boolean
    }
}

const REQUESTS_PER_MINUTE = 120
const POST_IMAGE_SIZE = 480

export interface SearchRouteOptions {
    deps: SearchPostsDeps
    sessionUserId: SessionUserId
    requestsPerMinute?: number
    /** Store settings for the limit, such as a shared Redis store. */
    rateLimit?: RateLimitPluginOptions
}

/** Global search. Never logs what a reader searched for. */
export function searchRoutes(
    options: SearchRouteOptions,
): FastifyPluginAsyncZod {
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))
        await app.register(rateLimit, { ...options.rateLimit, global: false })

        app.route({
            ...searchPostsContract,
            config: {
                rateLimit: {
                    max: options.requestsPerMinute ?? REQUESTS_PER_MINUTE,
                    timeWindow: "1 minute",
                    // After the session is read: the limit is the reader's.
                    hook: "preHandler",
                    keyGenerator: signedInUserId,
                },
            },
            handler: async (request, reply) => {
                const { q, kind, source, order, limit, cursor } = request.body
                const gone = new AbortController()
                reply.raw.once("close", () => {
                    if (!reply.raw.writableEnded) gone.abort()
                })
                try {
                    const found = await searchPosts(
                        {
                            userId: signedInUserId(request),
                            text: q,
                            kind,
                            rssLink: source,
                            order,
                            limit,
                            cursor,
                            signal: gone.signal,
                        },
                        options.deps,
                    )
                    return {
                        ok: true as const,
                        results: found.results.map(
                            ({ post, title, excerpt }) => ({
                                post: postSummaryView(post, POST_IMAGE_SIZE),
                                title,
                                excerpt,
                            }),
                        ),
                        nextCursor: found.nextCursor,
                        count: found.count,
                        approximate: found.approximate,
                    }
                } catch (error) {
                    if (!(error instanceof SearchUnavailable)) throw error
                    request.isKnownOutage = true
                    if (!gone.signal.aborted)
                        request.log.warn({ err: error }, "search failed")
                    return reply
                        .code(503)
                        .header(
                            "retry-after",
                            String(UNAVAILABLE_RETRY_AFTER_SECONDS),
                        )
                        .send(SEARCH_UNAVAILABLE)
                }
            },
        })
    }
}
