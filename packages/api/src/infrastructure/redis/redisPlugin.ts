import fp from "fastify-plugin"
import type { Redis } from "ioredis"
import {
    closeRedisConnection,
    createRedisConnection,
    pingRedis,
    type RedisRole,
    waitForRedis,
} from "./redisConnection.js"

export interface RedisHandle {
    /** Shared fail-fast connection for rate limits, publishing and health. */
    command: Redis
    /** Opens another connection for a role; it closes with the app. */
    connect(role: RedisRole): Redis
    checkRedisHealth(): Promise<boolean>
}

declare module "fastify" {
    interface FastifyInstance {
        redis: RedisHandle
    }
}

export interface RedisPluginOptions {
    url: string
}

export const redisPlugin = fp<RedisPluginOptions>(
    async function redisPlugin(fastify, options) {
        const opened: Redis[] = []
        const log = fastify.log.child({ component: "redis" })
        const connect = (role: RedisRole) => {
            const connection = createRedisConnection(options.url, role, log)
            opened.push(connection)
            return connection
        }
        const command = connect("command")
        // Give Redis a moment so the first requests do not fail closed; start
        // anyway when it is down, because reading does not need it.
        if (!(await waitForRedis(command))) {
            log.warn(
                {},
                "starting without Redis; it will be used once reachable",
            )
        }

        fastify.decorate("redis", {
            command,
            connect,
            checkRedisHealth: () => pingRedis(command),
        })
        fastify.addHook("onClose", async () => {
            await Promise.all(opened.map(closeRedisConnection))
        })
    },
    { name: "redis" },
)
