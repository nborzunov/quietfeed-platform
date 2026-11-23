import { createRequire } from "node:module"
import type {
    FastifyRateLimitStore,
    FastifyRateLimitStoreCtor,
    RateLimitPluginOptions,
} from "@fastify/rate-limit"
import type { Redis } from "ioredis"

const require = createRequire(import.meta.url)
const RedisStore: new (
    continueExceeding: boolean,
    exponentialBackoff: boolean,
    redis: Redis,
    key: string,
) => FastifyRateLimitStore = require("@fastify/rate-limit/store/RedisStore.js")

/** Error code of a request refused because the shared limit cannot be checked. */
export const RATE_LIMIT_UNAVAILABLE = "RATE_LIMIT_UNAVAILABLE"

class RateLimitUnavailable extends Error {
    readonly statusCode = 503
    readonly code = RATE_LIMIT_UNAVAILABLE

    constructor(cause: unknown) {
        super("The rate limit cannot be checked right now", { cause })
    }
}

/** Wraps a store so a Redis failure refuses the request with a 503. */
function failClosed(store: FastifyRateLimitStore): FastifyRateLimitStore {
    return {
        incr(key, callback, timeWindow, max) {
            store.incr(
                key,
                (error, result) =>
                    error
                        ? callback(new RateLimitUnavailable(error))
                        : callback(null, result),
                timeWindow,
                max,
            )
        },
        child(routeOptions) {
            return failClosed(store.child(routeOptions))
        },
    }
}

export interface RedisRateLimitOptions {
    /** Key prefix, so limits of different route groups never share counters. */
    nameSpace: string
    /**
     * `true` refuses requests (503, code RATE_LIMIT_UNAVAILABLE) when Redis is
     * unavailable; `false` lets them through unlimited.
     */
    failClosed: boolean
}

/**
 * `@fastify/rate-limit` options that keep counters in Redis, so every API
 * instance enforces one shared limit. Use a fail-fast (`command`) connection.
 */
export function redisRateLimit(
    redis: Redis,
    options: RedisRateLimitOptions,
): RateLimitPluginOptions {
    if (!options.failClosed) {
        return { redis, nameSpace: options.nameSpace, skipOnError: true }
    }
    const store = function (
        this: unknown,
        settings: { continueExceeding?: boolean; exponentialBackoff?: boolean },
    ) {
        return failClosed(
            new RedisStore(
                settings.continueExceeding ?? false,
                settings.exponentialBackoff ?? false,
                redis,
                options.nameSpace,
            ),
        )
    } as unknown as FastifyRateLimitStoreCtor
    return { store, skipOnError: false }
}
