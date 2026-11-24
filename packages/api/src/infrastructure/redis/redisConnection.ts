import { Redis, type RedisOptions } from "ioredis"

/**
 * How a connection is used, which decides its failure behaviour:
 * - `command`: rate limits, publishing, health. Fails fast while Redis is down.
 * - `producer`: BullMQ queues that add jobs. Fails fast while Redis is down.
 * - `worker`: BullMQ workers and schedulers. Waits for Redis to return.
 * - `subscriber`: pub/sub listener. Waits and resubscribes after reconnecting.
 */
export type RedisRole = "command" | "producer" | "worker" | "subscriber"

const SENTINEL_SCHEMES = new Set([
    "redis+sentinel",
    "redis-sentinel",
    "rediss+sentinel",
])

/** Reconnect delay: grows with each attempt, capped at 5 s, with jitter. */
export function reconnectDelay(attempt: number): number {
    return Math.min(attempt * 200, 5_000) + Math.floor(Math.random() * 100)
}

function decode(value: string | undefined): string | undefined {
    if (value === undefined || value === "") return undefined
    return decodeURIComponent(value)
}

function parseHosts(hosts: string, defaultPort: number) {
    return hosts.split(",").map((entry) => {
        const match = entry.trim().match(/^\[?([^\]]+?)\]?(?::(\d+))?$/)
        if (!match?.[1]) throw new Error("REDIS_URL has an invalid host list")
        return {
            host: match[1],
            port: match[2] ? Number(match[2]) : defaultPort,
        }
    })
}

/**
 * Converts REDIS_URL into ioredis options. Supported forms:
 * - `redis://[user:password@]host[:port][/db]` and `rediss://` for TLS
 * - `redis+sentinel://[user:password@]host:26379,host2:26379/<master>[/db]`
 *   (`rediss+sentinel://` uses TLS for Redis and Sentinel). Query parameters
 *   `sentinelUsername` and `sentinelPassword` authenticate against Sentinel.
 */
export function parseRedisUrl(url: string): RedisOptions {
    const scheme = url.slice(0, url.indexOf("://"))
    if (SENTINEL_SCHEMES.has(scheme)) return parseSentinelUrl(url, scheme)
    if (scheme !== "redis" && scheme !== "rediss") {
        throw new Error(
            "REDIS_URL must start with redis://, rediss:// or redis+sentinel://",
        )
    }
    const parsed = new URL(url)
    const db = parsed.pathname.replace(/^\//, "")
    return {
        host: parsed.hostname.replace(/^\[|\]$/g, "") || "localhost",
        port: parsed.port ? Number(parsed.port) : 6379,
        username: decode(parsed.username),
        password: decode(parsed.password),
        db: db ? Number(db) : undefined,
        tls: scheme === "rediss" ? {} : undefined,
    }
}

function parseSentinelUrl(url: string, scheme: string): RedisOptions {
    const match = url.match(
        /^[^:]+:\/\/(?:([^@/]*)@)?([^/?]+)\/([^/?]+)(?:\/(\d+))?\/?(?:\?(.*))?$/,
    )
    if (!match?.[2] || !match[3]) {
        throw new Error(
            "A Sentinel REDIS_URL needs hosts and a master name: redis+sentinel://host:26379,host2:26379/mymaster",
        )
    }
    const [user, password] = (match[1] ?? "").split(":")
    const query = new URLSearchParams(match[5] ?? "")
    const tls = scheme === "rediss+sentinel"
    return {
        sentinels: parseHosts(match[2], 26379),
        name: decode(match[3]),
        username: decode(user),
        password: decode(password),
        db: match[4] ? Number(match[4]) : undefined,
        sentinelUsername: decode(query.get("sentinelUsername") ?? undefined),
        sentinelPassword: decode(query.get("sentinelPassword") ?? undefined),
        tls: tls ? {} : undefined,
        enableTLSForSentinelMode: tls || undefined,
        sentinelRetryStrategy: reconnectDelay,
        // Follow master changes announced by Sentinel instead of waiting for errors.
        failoverDetector: true,
    }
}

const ROLE_OPTIONS: Record<RedisRole, RedisOptions> = {
    command: { enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    producer: { enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    // BullMQ requires workers to retry forever so blocking calls survive outages.
    worker: { maxRetriesPerRequest: null },
    subscriber: { maxRetriesPerRequest: null },
}

export interface RedisConnectionLog {
    warn(details: object, message: string): void
    info(details: object, message: string): void
}

/**
 * Opens a Redis connection for one role. It reconnects with backoff forever,
 * reconnects when a failover turns the node read-only, and logs state changes
 * once per outage instead of once per attempt.
 */
export function createRedisConnection(
    url: string,
    role: RedisRole,
    log?: RedisConnectionLog,
): Redis {
    const connection = new Redis({
        ...parseRedisUrl(url),
        ...ROLE_OPTIONS[role],
        connectionName: `media-crawler:${role}`,
        retryStrategy: reconnectDelay,
        // After a failover the old master becomes a replica; reconnect and retry.
        reconnectOnError: (error) =>
            error.message.startsWith("READONLY") ? 2 : false,
    })
    let down = false
    connection.on("error", (error: Error) => {
        if (down) return
        down = true
        log?.warn({ role, err: error }, "redis connection lost")
    })
    connection.on("ready", () => {
        if (!down) return
        down = false
        log?.info({ role }, "redis connection restored")
    })
    return connection
}

/** Resolves true once the connection is ready, or false after the timeout. */
export async function waitForRedis(
    connection: Redis,
    timeoutMs = 3_000,
): Promise<boolean> {
    if (connection.status === "ready") return true
    return new Promise((resolve) => {
        const done = (ready: boolean) => {
            clearTimeout(timer)
            connection.off("ready", onReady)
            resolve(ready)
        }
        const onReady = () => done(true)
        const timer = setTimeout(() => done(false), timeoutMs)
        connection.on("ready", onReady)
    })
}

/** True when Redis answers PING within the timeout. */
export async function pingRedis(
    connection: Redis,
    timeoutMs = 1_000,
): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined
    try {
        const timeout = new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs)
        })
        const reply = await Promise.race([
            connection.ping().then((value) => value === "PONG"),
            timeout,
        ])
        return reply
    } catch {
        return false
    } finally {
        clearTimeout(timer)
    }
}

/** Closes a connection, dropping it if Redis is unreachable. */
export async function closeRedisConnection(connection: Redis): Promise<void> {
    if (connection.status === "end") return
    if (connection.status !== "ready") {
        connection.disconnect()
        return
    }
    try {
        await connection.quit()
    } catch {
        connection.disconnect()
    }
}

const REDIS_UNAVAILABLE_MESSAGES = [
    "Connection is closed",
    "enableOfflineQueue options is false",
    "Reached the max retries per request limit",
]

/** True when a fail-fast connection refused a command because Redis is down. */
export function isRedisUnavailable(error: unknown): boolean {
    let current: unknown = error
    for (let depth = 0; depth < 5; depth += 1) {
        if (!(current instanceof Error)) return false
        if (current.name === "MaxRetriesPerRequestError") return true
        const message = current.message
        if (REDIS_UNAVAILABLE_MESSAGES.some((text) => message.includes(text)))
            return true
        current = current.cause
    }
    return false
}
