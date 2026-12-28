import rateLimit, { type RateLimitPluginOptions } from "@fastify/rate-limit"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { SearchSettingsRepository } from "../domain/search/searchSettingsRepository.js"
import type { AuthDeps } from "../application/auth/authDeps.js"
import { SESSION_MAX_AGE_SECONDS } from "../domain/auth/signIn.js"
import { readSession } from "../application/auth/readSession.js"
import { requestSignInCode } from "../application/auth/requestSignInCode.js"
import { signOut } from "../application/auth/signOut.js"
import { verifySignInCode } from "../application/auth/verifySignInCode.js"
import {
    getAccountContract,
    requestSignInCodeContract,
    signOutContract,
    verifySignInCodeContract,
    type AccountView,
} from "./contracts/index.js"
import {
    CODE_TOO_SOON,
    INVALID_CODE,
    INVALID_EMAIL,
    MAIL_FAILED,
    SIGNED_OUT,
} from "./errors.js"

export const SESSION_COOKIE = "session"

export interface AuthRouteOptions {
    auth: AuthDeps
    secureCookie: boolean
    /** What the account says about global search. */
    search: { enabled: boolean; settings: SearchSettingsRepository }
    /** Told that a signed-in reader opened the app; it may fail. */
    readerActive?: (userId: string) => Promise<void>
    rateLimitMax?: number
    /**
     * Store settings for the sign-in limits, such as a shared Redis store.
     * A store error with code RATE_LIMIT_UNAVAILABLE refuses the request with 503
     * (`registerErrorHandling`): without a working limit no code is sent or checked.
     */
    rateLimit?: RateLimitPluginOptions
}

export function authRoutes(options: AuthRouteOptions): FastifyPluginAsyncZod {
    const max = options.rateLimitMax ?? 10

    async function accountView(user: {
        id: string
        email: string
    }): Promise<AccountView> {
        const settings = await options.search.settings.find(user.id)
        return {
            id: user.id,
            email: user.email,
            searchEnabled: options.search.enabled,
            searchText: settings?.text ?? true,
        }
    }

    return async (app) => {
        app.addHook("onRequest", async (_request, reply) => {
            reply.header("cache-control", "no-store")
        })
        await app.register(rateLimit, { ...options.rateLimit, global: false })

        app.route({
            ...requestSignInCodeContract,
            config: { rateLimit: { max, timeWindow: "1 minute" } },
            handler: async (request, reply) => {
                const result = await requestSignInCode(
                    request.body.email,
                    options.auth,
                )
                if (!("error" in result)) return { ok: true as const }
                if (result.error === "invalid-email")
                    return reply.code(400).send(INVALID_EMAIL)
                if (result.error === "too-soon")
                    return reply
                        .header("retry-after", String(result.retryAfterSeconds))
                        .code(429)
                        .send(CODE_TOO_SOON)
                request.log.error({ err: result.cause }, "sign-in email failed")
                return reply.code(502).send(MAIL_FAILED)
            },
        })

        app.route({
            ...verifySignInCodeContract,
            config: { rateLimit: { max, timeWindow: "1 minute" } },
            handler: async (request, reply) => {
                const result = await verifySignInCode(
                    request.body,
                    options.auth,
                )
                if ("error" in result && result.error === "invalid-email")
                    return reply.code(400).send(INVALID_EMAIL)
                if ("error" in result) return reply.code(401).send(INVALID_CODE)
                reply.setCookie(SESSION_COOKIE, result.token, {
                    ...cookieOptions(options.secureCookie),
                    maxAge: SESSION_MAX_AGE_SECONDS,
                })
                return accountView(result)
            },
        })

        app.route({
            ...signOutContract,
            handler: async (request, reply) => {
                await signOut(
                    {
                        token: request.cookies[SESSION_COOKIE],
                        pushEndpoint: request.body?.pushEndpoint,
                    },
                    options.auth,
                )
                reply.clearCookie(
                    SESSION_COOKIE,
                    cookieOptions(options.secureCookie),
                )
                return { ok: true as const }
            },
        })

        app.route({
            ...getAccountContract,
            handler: async (request, reply) => {
                const user = await readSession(
                    request.cookies[SESSION_COOKIE],
                    options.auth,
                )
                if (!user) return reply.code(401).send(SIGNED_OUT)
                // The app asks this when it opens; the answer does not wait.
                options.readerActive?.(user.id).catch((error: unknown) => {
                    request.log.warn(
                        { err: error },
                        "reader not noted as active",
                    )
                })
                return accountView(user)
            },
        })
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
