import type { FastifyReply, FastifyRequest } from "fastify"
import { SESSION_COOKIE } from "./auth.js"
import { SIGNED_OUT } from "./errors.js"

/** Resolves a session cookie to the signed-in user's id. */
export type SessionUserId = (
    token: string | undefined,
) => Promise<string | undefined>

declare module "fastify" {
    interface FastifyRequest {
        /** Set by `requireSignedIn`; read it with `signedInUserId`. */
        signedInUserId?: string
    }
}

/**
 * preHandler for the signed-in user's private routes (settings, Digests,
 * notifications): never cached, 401 without a session.
 */
export function requireSignedIn(sessionUserId: SessionUserId) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
        reply.header("cache-control", "no-store")
        const userId = await sessionUserId(request.cookies[SESSION_COOKIE])
        if (!userId) return reply.code(401).send(SIGNED_OUT)
        request.signedInUserId = userId
    }
}

/** The user `requireSignedIn` admitted. */
export function signedInUserId(request: FastifyRequest): string {
    const userId = request.signedInUserId
    if (!userId) throw new Error("requireSignedIn must run before this route")
    return userId
}
