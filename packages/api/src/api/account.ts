import rateLimit, { type RateLimitPluginOptions } from "@fastify/rate-limit"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyRequest } from "fastify"
import type { AccountDeps } from "../application/accounts/accountDeps.js"
import { deleteAccount } from "../application/accounts/deleteAccount.js"
import {
    exportAccountData,
    listSubscriptionOutline,
} from "../application/accounts/exportAccount.js"
import { ErasureNotConfirmed } from "../domain/accounts/account.js"
import type { User } from "../domain/users/user.js"
import { cookieOptions, SESSION_COOKIE } from "./auth.js"
import {
    deleteAccountContract,
    exportAccountContract,
    exportSubscriptionsContract,
} from "./contracts/index.js"
import { SIGNED_OUT } from "./errors.js"
import { subscriptionsOpml } from "./opml.js"

export interface AccountRouteOptions {
    deps: AccountDeps
    sessionUser: (token: string | undefined) => Promise<User | null>
    secureCookie: boolean
    rateLimitMax?: number
    /** Store settings for the export limits, such as a shared Redis store. */
    rateLimit?: RateLimitPluginOptions
}

declare module "fastify" {
    interface FastifyRequest {
        accountUser?: User
    }
}

function attachment(name: string, extension: string, now: Date) {
    const day = now.toISOString().slice(0, 10)
    return `attachment; filename="media-crawler-${name}-${day}.${extension}"`
}

export function accountRoutes(
    options: AccountRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    // Exports read every stored Post for the account, so each session is throttled.
    const limited = {
        rateLimit: {
            max: options.rateLimitMax ?? 10,
            timeWindow: "1 minute",
            keyGenerator: (request: FastifyRequest) =>
                request.cookies[SESSION_COOKIE] ?? request.ip,
        },
    }
    return async (app) => {
        await app.register(rateLimit, { ...options.rateLimit, global: false })
        app.addHook("preHandler", async (request, reply) => {
            reply.header("cache-control", "no-store")
            const user = await options.sessionUser(
                request.cookies[SESSION_COOKIE],
            )
            if (!user) return reply.code(401).send(SIGNED_OUT)
            request.accountUser = user
        })

        app.route({
            ...exportSubscriptionsContract,
            config: limited,
            handler: async (request, reply) => {
                const opml = subscriptionsOpml(
                    await listSubscriptionOutline(request.accountUser!, deps),
                    deps.now(),
                )
                return reply
                    .header("content-type", "text/x-opml; charset=utf-8")
                    .header(
                        "content-disposition",
                        attachment("subscriptions", "opml", deps.now()),
                    )
                    .send(opml)
            },
        })

        app.route({
            ...exportAccountContract,
            config: limited,
            handler: async (request, reply) => {
                const exported = await exportAccountData(
                    request.accountUser!,
                    deps,
                )
                return reply
                    .header("content-type", "application/json; charset=utf-8")
                    .header(
                        "content-disposition",
                        attachment("export", "json", deps.now()),
                    )
                    .send(JSON.stringify(exported, null, 2))
            },
        })

        app.route({
            ...deleteAccountContract,
            config: limited,
            handler: async (request, reply) => {
                try {
                    await deleteAccount(
                        {
                            user: request.accountUser!,
                            confirmation: request.body.confirmation,
                        },
                        deps,
                        request.log,
                    )
                } catch (error) {
                    if (!(error instanceof ErasureNotConfirmed)) throw error
                    return reply.code(400).send({
                        error: "not-confirmed",
                    })
                }
                reply.clearCookie(
                    SESSION_COOKIE,
                    cookieOptions(options.secureCookie),
                )
                return { ok: true as const }
            },
        })
    }
}
