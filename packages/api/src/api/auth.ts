import rateLimit, { type RateLimitPluginOptions } from "@fastify/rate-limit"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import { z } from "zod"
import type { AuthDeps } from "../application/auth/authDeps.js"
import { SESSION_MAX_AGE_SECONDS } from "../domain/auth/signIn.js"
import { readSession } from "../application/auth/readSession.js"
import { requestSignInCode } from "../application/auth/requestSignInCode.js"
import { revokeSession } from "../application/auth/revokeSession.js"
import { verifySignInCode } from "../application/auth/verifySignInCode.js"

export const SESSION_COOKIE = "session"

/** Response body for a request without a valid session. */
export const SIGNED_OUT = {
    error: "signed-out",
    message: "Sign in required",
} as const

export const failure = z.object({
    error: z.string(),
    message: z.string(),
})

const account = z.object({
    id: z.string(),
    email: z.string(),
})

export interface AuthRouteOptions {
    auth: AuthDeps
    secureCookie: boolean
    rateLimitMax?: number
    /**
     * Store settings for the sign-in limits, such as a shared Redis store.
     * A store error with code RATE_LIMIT_UNAVAILABLE refuses the request with 503.
     */
    rateLimit?: RateLimitPluginOptions
}

const RATE_LIMIT_UNAVAILABLE = {
    error: "unavailable",
    message: "Sign-in is temporarily unavailable. Try again in a moment.",
} as const

export function authRoutes(options: AuthRouteOptions): FastifyPluginAsyncZod {
    const max = options.rateLimitMax ?? 10

    return async (app) => {
        // Sign-in limits fail closed: without a working limit no code is sent or checked.
        app.setErrorHandler((error, request, reply) => {
            if (
                error instanceof Error &&
                "code" in error &&
                error.code === "RATE_LIMIT_UNAVAILABLE"
            ) {
                request.log.error(
                    { err: error },
                    "sign-in rate limit unavailable",
                )
                return reply.code(503).send(RATE_LIMIT_UNAVAILABLE)
            }
            return reply.send(error)
        })
        app.addHook("onRequest", async (_request, reply) => {
            reply.header("cache-control", "no-store")
        })
        await app.register(rateLimit, { ...options.rateLimit, global: false })

        app.post(
            "/auth/sign-in/request",
            {
                config: {
                    rateLimit: { max, timeWindow: "1 minute" },
                },
                schema: {
                    body: z.object({ email: z.string() }),
                    response: {
                        200: z.object({ ok: z.literal(true) }),
                        400: failure,
                        429: failure,
                        502: failure,
                        503: failure,
                    },
                },
            },
            async (request, reply) => {
                const result = await requestSignInCode(
                    request.body.email,
                    options.auth,
                )
                if (!("error" in result)) return { ok: true as const }
                if (result.error === "invalid-email") {
                    return reply.code(400).send({
                        error: result.error,
                        message: "Enter a valid email",
                    })
                }
                if (result.error === "too-soon") {
                    return reply
                        .header("retry-after", String(result.retryAfterSeconds))
                        .code(429)
                        .send({
                            error: result.error,
                            message:
                                "Wait a minute before requesting another code",
                        })
                }
                request.log.error({ err: result.cause }, "sign-in email failed")
                return reply.code(502).send({
                    error: result.error,
                    message: "Could not send the sign-in email",
                })
            },
        )

        app.post(
            "/auth/sign-in/verify",
            {
                config: {
                    rateLimit: { max, timeWindow: "1 minute" },
                },
                schema: {
                    body: z.object({
                        email: z.string(),
                        code: z.string(),
                    }),
                    response: {
                        200: account,
                        400: failure,
                        401: failure,
                        503: failure,
                    },
                },
            },
            async (request, reply) => {
                const result = await verifySignInCode(
                    request.body,
                    options.auth,
                )
                if ("error" in result) {
                    if (result.error === "invalid-email") {
                        return reply.code(400).send({
                            error: result.error,
                            message: "Enter a valid email",
                        })
                    }
                    return reply.code(401).send({
                        error: result.error,
                        message: "That code is invalid or expired",
                    })
                }
                reply.setCookie(SESSION_COOKIE, result.token, {
                    ...cookieOptions(options.secureCookie),
                    maxAge: SESSION_MAX_AGE_SECONDS,
                })
                return { id: result.id, email: result.email }
            },
        )

        app.post(
            "/auth/sign-out",
            {
                schema: {
                    response: {
                        200: z.object({ ok: z.literal(true) }),
                    },
                },
            },
            async (request, reply) => {
                await revokeSession(
                    request.cookies[SESSION_COOKIE],
                    options.auth,
                )
                reply.clearCookie(
                    SESSION_COOKIE,
                    cookieOptions(options.secureCookie),
                )
                return { ok: true as const }
            },
        )

        app.get(
            "/auth/me",
            {
                schema: {
                    response: {
                        200: account,
                        401: failure,
                    },
                },
            },
            async (request, reply) => {
                const user = await readSession(
                    request.cookies[SESSION_COOKIE],
                    options.auth,
                )
                if (!user) return reply.code(401).send(SIGNED_OUT)
                return { id: user.id, email: user.email }
            },
        )
    }
}

export function cookieOptions(secure: boolean) {
    return {
        httpOnly: true,
        path: "/",
        sameSite: "strict" as const,
        secure,
    }
}
