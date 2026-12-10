import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyReply } from "fastify"
import {
    applyUnsubscribe,
    previewUnsubscribe,
    type UnsubscribeDeps,
    type UnsubscribeOutcome,
} from "../application/notifications/unsubscribe.js"
import { InvalidUnsubscribeToken } from "../domain/notifications/unsubscribeToken.js"
import {
    applyUnsubscribeContract,
    oneClickUnsubscribeContract,
    previewUnsubscribeContract,
} from "./contracts/index.js"

/**
 * Public unsubscribe endpoints (no session): the signed token is the authority.
 * Each token performs one action and never changes the global Email channel.
 */
export function unsubscribeRoutes(
    deps: UnsubscribeDeps,
): FastifyPluginAsyncZod {
    return async (app) => {
        // RFC 8058 one-click requests are multipart (SHOULD) or form-encoded (MAY);
        // the token is in the query, so the body (`List-Unsubscribe=One-Click`)
        // only needs to be accepted, never parsed.
        app.addContentTypeParser(
            ["application/x-www-form-urlencoded", "multipart/form-data"],
            { parseAs: "string", bodyLimit: 1024 },
            (_request, body, done) => done(null, body),
        )
        app.addHook("onRequest", async (_request, reply) => {
            reply.header("cache-control", "no-store")
            reply.header("referrer-policy", "no-referrer")
        })

        app.route({
            ...previewUnsubscribeContract,
            handler: (request, reply) =>
                answer(reply, () =>
                    previewUnsubscribe(deps, request.query.token),
                ),
        })

        app.route({
            ...applyUnsubscribeContract,
            handler: (request, reply) =>
                answer(reply, () => applyUnsubscribe(deps, request.body.token)),
        })

        app.route({
            ...oneClickUnsubscribeContract,
            handler: async (request, reply) => {
                try {
                    await applyUnsubscribe(deps, request.query.token)
                } catch (error) {
                    if (!(error instanceof InvalidUnsubscribeToken)) throw error
                    return reply.code(400).send(invalidToken(error))
                }
                return { ok: true as const }
            },
        })
    }
}

async function answer(
    reply: FastifyReply,
    work: () => Promise<UnsubscribeOutcome>,
) {
    try {
        return { ok: true as const, ...(await work()) }
    } catch (error) {
        if (!(error instanceof InvalidUnsubscribeToken)) throw error
        return reply.code(400).send(invalidToken(error))
    }
}

function invalidToken(error: InvalidUnsubscribeToken) {
    return { error: "invalid-token", message: error.message }
}
